"use server";

import { isTouristClaims } from "@/lib/auth/claims";
import { REFERENCE_PATTERN, touristDetailsSchema } from "@/lib/bookings/schemas";
import { setCurrencyCookie } from "@/lib/fx/cookie";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { savedCurrencyOf } from "./account";
import {
  bookingLinkCookie,
  checkBookingLink,
  clearBookingLinkCookie,
  countFailedCheck,
  hasAuthCookie,
  type LinkBooking,
} from "./booking-link-check";
import { loadMyDetails, saveMyDetails } from "./details";
import { getTouristSession } from "./queries";
import { prepareTouristSignIn } from "./send-code";
import { normalizeTouristEmail, SIGN_IN_VERIFY_TYPE } from "./sign-in";

// Spec 0020 AC-3 to AC-5: "Sign in and save my details" from the confirmation email. Only a press on
// the page's button gets here (mail scanners only open the page), after the page showed the email it
// signs in with. The token comes from the httpOnly cookie `/sign-in/open` set, never from the
// browser's request. The link is checked (failed checks counted per address, rule 9) and used once;
// then the tourist account of the booking's lead email is made if needed and signed in on this
// device with the server's own Supabase client, and the booking's details are saved to it. A device
// already signed in with that email only gets the details; one signed in with another email is
// refused (security review 2026-12-10), so a session is never switched silently. Errors are reported
// with a stage and a code only: never the email, a token, or the booking's details (rule 3).

export type BookingLinkResult =
  | { ok: true }
  | {
      ok: false;
      code: "expired" | "rate_limited" | "other_account" | "unavailable";
      minutes?: number;
    };

type ServerClient = Awaited<ReturnType<typeof createClient>>;

function report(stage: string, error: unknown) {
  raiseAlert(
    "Booking email sign in failed",
    { stage, error: error instanceof Error ? error.message : "unknown" },
    "error",
  );
}

/**
 * AC-4: what the booking adds to the account. As at checkout (spec 0019 AC-10), saved name and
 * nationality stay and the phone is the booking's; with nothing saved, all three come from the
 * booking. Nothing when the booking's details were erased or no longer pass the checkout rules. A
 * failure is logged and never stops the sign in.
 */
async function rememberBookingDetails(booking: LinkBooking, client: ServerClient) {
  if (booking.details_erased_at) return;
  const lead = (booking.travelers ?? []).find((traveler) => traveler.position === 1);
  const fromBooking = touristDetailsSchema.safeParse({
    fullName: lead?.full_name,
    phone: booking.lead_phone,
    nationality: booking.lead_nationality,
  });
  if (!fromBooking.success) return;
  try {
    const saved = await loadMyDetails(client);
    const kept = saved
      ? touristDetailsSchema.safeParse({ ...saved, phone: fromBooking.data.phone })
      : null;
    const result = await saveMyDetails(kept?.success ? kept.data : fromBooking.data, client);
    if (!result.ok) logger.warn("tourist.booking_link_details_not_saved", { code: result.code });
  } catch (error) {
    logger.warn("tourist.booking_link_details_not_saved", {
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

export async function signInWithBookingLink(input: {
  reference: unknown;
}): Promise<BookingLinkResult> {
  const reference =
    typeof input.reference === "string" && REFERENCE_PATTERN.test(input.reference)
      ? input.reference
      : null;
  if (!reference) return { ok: false, code: "expired" };

  let stage = "check";
  try {
    // Spec 0012 AC-10: a staff session is never replaced by a tourist one (the page sends it away),
    // nor is a session whose claims could not be read.
    const session = await getTouristSession();
    if (session.status === "other") return { ok: false, code: "expired" };
    if (session.status === "anonymous" && (await hasAuthCookie())) {
      return { ok: false, code: "unavailable" };
    }

    const check = await checkBookingLink(reference, await bookingLinkCookie(reference));
    if (!check.ok) {
      if (check.code === "expired") await clearBookingLinkCookie(reference);
      return check;
    }
    const { booking, leadEmail, token, failedKey } = check;
    if (session.status === "tourist" && session.email !== leadEmail) {
      return { ok: false, code: "other_account" };
    }

    // AC-3: once only (the database settles two presses at the same moment). A used link counts as
    // a failed check.
    stage = "use";
    const { data: firstUse, error: useError } = await createAdminClient()
      .schema("api")
      .rpc("use_booking_sign_in_link", {
        p_booking_id: booking.id,
        p_expires_at: new Date(token.expiresAt * 1000).toISOString(),
      });
    if (useError) throw new Error(`Recording the link use failed (${useError.code}).`);
    await clearBookingLinkCookie(reference);
    if (!firstUse) {
      await countFailedCheck(failedKey);
      return { ok: false, code: "expired" };
    }

    const supabase = await createClient();
    if (session.status !== "tourist") {
      // AC-3: the same account rules as "Send code": staff and unmarked users get no session.
      stage = "prepare";
      const prepared = await prepareTouristSignIn(leadEmail, booking.locale === "ar" ? "ar" : "en");
      if (prepared.outcome !== "ready") return { ok: false, code: "expired" };

      stage = "verify";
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
    }

    stage = "details";
    await rememberBookingDetails(booking, supabase);
    return { ok: true };
  } catch (error) {
    report(stage, error);
    return { ok: false, code: "unavailable" };
  }
}
