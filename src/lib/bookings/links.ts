import "server-only";
import type { AppLocale } from "@/i18n/routing";
import { appOrigin, localePath } from "@/lib/site";
import { linkToken, type TokenSubject } from "./tokens";

// URLs the payment flow hands out (spec 0004 value sourcing). Always built from `appOrigin()`, never
// from a request's Host header. The URLs given to XPay carry no token.

/** The booking page path; the checkout cookie opens it in the browser that booked. */
export function bookingPagePath(reference: string, locale: AppLocale): string {
  return localePath(locale, `/bookings/${reference}`);
}

/**
 * The shareable booking link (email, Share button): the link token can only view (AC-28). It opens
 * `/bookings/<reference>/open`, which moves the token into a view cookie and shows the clean page,
 * so the token never sits in a page address that analytics or replays record (G1 review 2026-10-11).
 */
export function bookingLinkUrl(
  booking: TokenSubject & { reference: string; locale: AppLocale },
): string {
  const token = linkToken({ id: booking.id, tokenVersion: booking.tokenVersion });
  return `${appOrigin()}${bookingOpenPath(booking.reference, booking.locale)}?token=${token}`;
}

/** Where a booking link lands first (a route, never a rendered page). */
export function bookingOpenPath(reference: string, locale: AppLocale): string {
  return localePath(locale, `/bookings/${reference}/open`);
}

/** Spec 0012 AC-13: My bookings, where a tourist signs in with their email (no token). */
export function myBookingsUrl(locale: AppLocale): string {
  return `${appOrigin()}${localePath(locale, "/bookings")}`;
}

/** The checkout page path (the checkout cookie opens it). */
export function checkoutPagePath(reference: string, locale: AppLocale): string {
  return localePath(locale, `/checkout/${reference}`);
}

/**
 * Where XPay returns the tourist. Plain concatenation: XPay replaces `{CHECKOUT_SESSION_ID}` only
 * when the braces arrive unencoded.
 */
export function checkoutReturnUrl(reference: string, locale: AppLocale): string {
  return `${appOrigin()}${localePath(locale, `/checkout/${reference}/return`)}?session_id={CHECKOUT_SESSION_ID}`;
}

/**
 * Back from XPay's page: proves nothing about the payment, only asks our server to settle it (AC-25).
 * The cancel token keeps any other link from triggering that (G1 review 2026-10-11).
 */
export function checkoutCancelUrl(
  reference: string,
  locale: AppLocale,
  cancelToken: string,
): string {
  return `${appOrigin()}${localePath(locale, `/checkout/${reference}`)}?payment=cancelled&ct=${cancelToken}`;
}

/** Spec 0033: a custom trip's date holds this one booking, so its admin page is the booking's. */
export function adminBookingUrl(reference: string): string {
  return `${appOrigin()}/admin/bookings/${reference}`;
}

export function adminDepartureUrl(tripId: string, departureId: string): string {
  return `${appOrigin()}/admin/trips/${tripId}/departures/${departureId}`;
}
