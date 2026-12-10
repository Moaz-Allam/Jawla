import "server-only";
import { cookies, headers } from "next/headers";
import { platform } from "@/config/platform";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit, rateLimitRetryAfter, retryMinutes } from "@/lib/bookings/rate-limit";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { isDeployment } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  bookingLinkExpired,
  bookingLinkMatches,
  bookingSignInCookieName,
  type ParsedBookingLinkToken,
  parseBookingLinkToken,
} from "./booking-link";
import { normalizeTouristEmail } from "./sign-in";

// Spec 0020 AC-2, AC-3: checking the confirmation email's sign in link, for the page (which shows the
// email it signs in with, security review 2026-12-10) and for the button. The token comes only from
// the httpOnly cookie that `/sign-in/open` set. Failed checks are counted per network address before
// the booking is read (rule 9); every refusal looks the same. Uses the secret key through
// `src/lib/supabase/admin.ts` (rule 4) and reads no tourist data but the lead email and, for the
// save, the lead traveller's details.

export type LinkBooking = {
  id: string;
  lead_email: string | null;
  lead_phone: string | null;
  lead_nationality: string | null;
  confirmed_at: string | null;
  details_erased_at: string | null;
  locale: string;
  travelers: { position: number; full_name: string }[] | null;
};

export type BookingLinkCheck =
  | {
      ok: true;
      booking: LinkBooking;
      leadEmail: string;
      token: ParsedBookingLinkToken;
      failedKey: string;
    }
  | { ok: false; code: "expired" | "rate_limited"; minutes?: number };

const FAILED_KEY = "tsign:booking-link";
const AUTH_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

/** The link token this browser holds for the booking, if any. */
export async function bookingLinkCookie(reference: string): Promise<string | null> {
  return (await cookies()).get(bookingSignInCookieName(reference))?.value ?? null;
}

/** Drops the link cookie once the link is used or refused (server actions only). */
export async function clearBookingLinkCookie(reference: string): Promise<void> {
  (await cookies()).set(bookingSignInCookieName(reference), "", {
    httpOnly: true,
    secure: isDeployment(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

/**
 * Security review 2026-12-10: a Supabase session cookie whose claims could not be read (a passing
 * network fault) may be a staff session, which the link must never replace.
 */
export async function hasAuthCookie(): Promise<boolean> {
  return (await cookies()).getAll().some((cookie) => AUTH_COOKIE.test(cookie.name));
}

async function failedChecksKey(): Promise<string> {
  return `${FAILED_KEY}:${clientHash(addressKey(rawClientAddress(await headers())))}`;
}

/** Counts one more failed check against this address (rule 9). */
export async function countFailedCheck(failedKey: string): Promise<void> {
  await consumeRateLimit(createAdminClient(), failedKey, platform.bookingLinkFailureLimit);
}

async function linkBooking(reference: string): Promise<LinkBooking | null> {
  const { data, error } = await createAdminClient()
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
 * A malformed or expired token is refused without reading anything. Otherwise the address's limit
 * is checked first, and a missing booking, one never confirmed, one without a lead email, or a
 * signature that does not match counts as a failure. Throws on a database error.
 */
export async function checkBookingLink(reference: string, raw: unknown): Promise<BookingLinkCheck> {
  const token = parseBookingLinkToken(raw);
  if (!REFERENCE_PATTERN.test(reference) || !token || bookingLinkExpired(token)) {
    return { ok: false, code: "expired" };
  }
  const failedKey = await failedChecksKey();
  const limited = await rateLimitRetryAfter(
    createAdminClient(),
    failedKey,
    platform.bookingLinkFailureLimit,
  );
  if (!limited.ok) {
    return { ok: false, code: "rate_limited", minutes: retryMinutes(limited.retryAfterSeconds) };
  }

  const booking = await linkBooking(reference);
  const leadEmail = booking ? normalizeTouristEmail(booking.lead_email) : null;
  if (
    !booking ||
    !leadEmail ||
    !booking.confirmed_at ||
    !bookingLinkMatches({ bookingId: booking.id, leadEmail }, token)
  ) {
    await countFailedCheck(failedKey);
    return { ok: false, code: "expired" };
  }
  return { ok: true, booking, leadEmail, token, failedKey };
}
