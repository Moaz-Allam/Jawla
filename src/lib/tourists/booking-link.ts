import "server-only";
import { createHmac } from "node:crypto";
import type { AppLocale } from "@/i18n/routing";
import { appHmacSecret, tokenMatches } from "@/lib/bookings/tokens";
import { appOrigin, localePath } from "@/lib/site";
import { platform } from "@/config/platform";

// The confirmation email's "Sign in and save my details" link (spec 0020 AC-1, AC-3). The token is
// `<expiry, unix seconds>.<HMAC-SHA256(APP_HMAC_SECRET, "account-link:v1:<booking id>:<lead email>:
// <expiry>")>`: it names neither the booking id nor the email, is never stored, and is only good for
// the email address the booking was made with, until the expiry. Pure apart from the secret.

const TOKEN_PATTERN = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;

export type BookingLinkSubject = { bookingId: string; leadEmail: string };

function mac(subject: BookingLinkSubject, expiresAt: number, secret: string): string {
  return createHmac("sha256", secret)
    .update(`account-link:v1:${subject.bookingId}:${subject.leadEmail.toLowerCase()}:${expiresAt}`)
    .digest("base64url");
}

/** The link's lifetime in seconds, from the platform config (1 to 24 hours). */
export function bookingLinkLifetimeSeconds(
  hours: number = platform.touristSignIn.bookingLinkHours,
) {
  return Math.min(24, Math.max(1, Math.trunc(hours))) * 60 * 60;
}

/** A token for this booking's lead email, good until `now` plus the lifetime. */
export function bookingLinkToken(
  subject: BookingLinkSubject,
  now: Date = new Date(),
  secret: string = appHmacSecret(),
): string {
  const expiresAt = Math.floor(now.getTime() / 1000) + bookingLinkLifetimeSeconds();
  return `${expiresAt}.${mac(subject, expiresAt, secret)}`;
}

export type ParsedBookingLinkToken = { expiresAt: number; mac: string };

/** The token's parts when it has the right shape; says nothing about whether it is genuine. */
export function parseBookingLinkToken(input: unknown): ParsedBookingLinkToken | null {
  if (typeof input !== "string") return null;
  const match = TOKEN_PATTERN.exec(input);
  if (!match?.[1] || !match[2]) return null;
  return { expiresAt: Number(match[1]), mac: match[2] };
}

/** Whether the token's own expiry has passed (checked before anything else, never trusted alone). */
export function bookingLinkExpired(token: ParsedBookingLinkToken, now: Date = new Date()): boolean {
  return token.expiresAt * 1000 <= now.getTime();
}

/** Constant time: the token was made by us for this booking and this lead email. */
export function bookingLinkMatches(
  subject: BookingLinkSubject,
  token: ParsedBookingLinkToken,
  secret: string = appHmacSecret(),
): boolean {
  return tokenMatches(mac(subject, token.expiresAt, secret), token.mac);
}

/** The email's button: our own origin, never a request's host. */
export function bookingSignInUrl(
  booking: BookingLinkSubject & { reference: string; locale: AppLocale },
  now: Date = new Date(),
): string {
  const token = bookingLinkToken(booking, now);
  return `${appOrigin()}${localePath(booking.locale, `/bookings/${booking.reference}/sign-in`)}?token=${token}`;
}
