"use server";

import { headers } from "next/headers";
import { platform } from "@/config/platform";
import { isTouristClaims } from "@/lib/auth/claims";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit, rateLimitRetryAfter, retryMinutes } from "@/lib/bookings/rate-limit";
import {
  REFERENCE_PATTERN,
  type TouristDetails,
  touristDetailsSchema,
} from "@/lib/bookings/schemas";
import { setCurrencyCookie } from "@/lib/fx/cookie";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { savedCurrencyOf } from "./account";
import { bookingLinkExpired, bookingLinkMatches, parseBookingLinkToken } from "./booking-link";
import { saveMyDetails } from "./details";
import { prepareTouristSignIn } from "./send-code";
import { getTouristSession } from "./queries";
import { normalizeTouristEmail, SIGN_IN_VERIFY_TYPE } from "./sign-in";

// Spec 0020 AC-3 to AC-5: "Sign in and save my details" from the confirmation email. Only a press on
// the page's button gets here (mail scanners only open the page). The link is checked (failed checks
// counted per network address, rule 9), used once, and then the tourist account of the booking's
// lead email is made if needed and signed in on this device, with the server's own Supabase client;
// the booking's lead traveler name, phone, and nationality are saved to it. Errors are reported with
// a stage and a code only: never the email, a token, or the booking's details (rule 3).

export type BookingLinkResult =
  { ok: true } | { ok: false; code: "expired" | "rate_limited" | "unavailable"; minutes?: number };

const FAILED_KEY = "tsign:booking-link";

type LinkBooking = {
  id: string;
  lead_email: string | null;
  lead_phone: string | null;
  lead_nationality: string | null;
  confirmed_at: string | null;
  details_erased_at: string | null;
  locale: string;
  travelers: { position: number; full_name: string }[] | null;
};

function report(stage: string, error: unknown) {
  raiseAlert(
    "Booking email sign in failed",
    { stage, error: error instanceof Error ? error.message : "unknown" },
    "error",
  );
}

async function linkBooking(
  admin: ReturnType<typeof createAdminClient>,
  reference: string,
): Promise<LinkBooking | null> {
  const { data, error } = await admin
    .from("bookings")
    .select(
      `id, lead_email, lead_phone, lead_nationality, confirmed_at, details_erased_at, locale,
       travelers:booking_travelers(position, full_name)`,
    )
    .eq("reference", reference)
    .maybeSingle();
  if (error) throw new Error(`Booking email sign in: reading the booking failed (${error.code}).`);
  return data;
}

/**
 * AC-4: the lead traveler's details from the booking, checked by the checkout rules again, or null
 * when any is missing, erased, or no longer passes them.
 */
function bookingDetails(booking: LinkBooking): TouristDetails | null {
  if (booking.details_erased_at) return null;
  const lead = (booking.travelers ?? []).find((traveler) => traveler.position === 1);
  const parsed = touristDetailsSchema.safeParse({
    fullName: lead?.full_name,
    phone: booking.lead_phone,
    nationality: booking.lead_nationality,
  });
  return parsed.success ? parsed.data : null;
}

export async function signInWithBookingLink(input: {
  reference: unknown;
  token: unknown;
}): Promise<BookingLinkResult> {
  const reference =
    typeof input.reference === "string" && REFERENCE_PATTERN.test(input.reference)
      ? input.reference
      : null;
  const token = parseBookingLinkToken(input.token);
  if (!reference || !token || bookingLinkExpired(token)) return { ok: false, code: "expired" };

  let stage = "check";
  try {
    // Spec 0012 AC-10: a staff session is never replaced by a tourist one (the page sends it away).
    if ((await getTouristSession()).status === "other") return { ok: false, code: "expired" };
    const admin = createAdminClient();
    const limit = platform.bookingLinkFailureLimit;
    const failedKey = `${FAILED_KEY}:${clientHash(addressKey(rawClientAddress(await headers())))}`;
    const limited = await rateLimitRetryAfter(admin, failedKey, limit);
    if (!limited.ok) {
      return {
        ok: false,
        code: "rate_limited",
        minutes: retryMinutes(limited.retryAfterSeconds),
      };
    }

    const booking = await linkBooking(admin, reference);
    const leadEmail = booking ? normalizeTouristEmail(booking.lead_email) : null;
    if (
      !booking ||
      !leadEmail ||
      !booking.confirmed_at ||
      !bookingLinkMatches({ bookingId: booking.id, leadEmail }, token)
    ) {
      await consumeRateLimit(admin, failedKey, limit);
      return { ok: false, code: "expired" };
    }

    // AC-3: once only (the database settles two presses at the same moment).
    stage = "use";
    const { data: firstUse, error: useError } = await admin
      .schema("api")
      .rpc("use_booking_sign_in_link", {
        p_booking_id: booking.id,
        p_expires_at: new Date(token.expiresAt * 1000).toISOString(),
      });
    if (useError) throw new Error(`Recording the link use failed (${useError.code}).`);
    if (!firstUse) return { ok: false, code: "expired" };

    // AC-3: the same account rules as "Send code": staff and unmarked users get no session.
    stage = "prepare";
    const prepared = await prepareTouristSignIn(leadEmail, booking.locale === "ar" ? "ar" : "en");
    if (prepared.outcome !== "ready") return { ok: false, code: "expired" };

    stage = "verify";
    const supabase = await createClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: prepared.hashedToken,
      type: SIGN_IN_VERIFY_TYPE,
    });
    if (verifyError) throw new Error(`Signing in failed (${verifyError.code ?? "unknown"}).`);
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (
      !claims?.sub ||
      claims.sub !== prepared.user.id ||
      !isTouristClaims(claims) ||
      normalizeTouristEmail(claims.email) !== leadEmail
    ) {
      await supabase.auth.signOut({ scope: "local" });
      throw new Error("Signing in gave a session that is not the booking's tourist.");
    }
    // Spec 0016 AC-7: the account's saved display currency becomes this browser's.
    const currency = savedCurrencyOf(claims.user_metadata);
    if (currency) await setCurrencyCookie(currency);

    // AC-4: never blocks the sign in.
    const details = bookingDetails(booking);
    if (details) {
      try {
        const saved = await saveMyDetails(details, supabase);
        if (!saved.ok) logger.warn("tourist.booking_link_details_not_saved", { code: saved.code });
      } catch (error) {
        logger.warn("tourist.booking_link_details_not_saved", {
          error: error instanceof Error ? error.message : "unknown",
        });
      }
    }
    return { ok: true };
  } catch (error) {
    report(stage, error);
    return { ok: false, code: "unavailable" };
  }
}
