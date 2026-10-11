import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isDeployment } from "@/lib/site";

// Booking access (spec 0004, Q2 rule): two 256 bit HMACs of the booking id and its token version,
// with different labels, never stored. The checkout token lives only in an httpOnly cookie and is the
// only one that can save details, pay, or cancel; the link token goes in the booking link and can
// only view the booking page, so a shared link can never act on the booking.

type Env = Record<string, string | undefined>;

/** Used only on local machines and CI, where every booking is test data. */
const LOCAL_HMAC_SECRET = "leal-local-hmac-secret-for-dev-and-ci-only-never-deployed";

/**
 * APP_HMAC_SECRET: derives the access tokens and address hashes. Required on deployments (throws on
 * first use when missing, so checkout refuses rather than hands out guessable tokens).
 */
export function appHmacSecret(env: Env = process.env): string {
  const value = env.APP_HMAC_SECRET;
  if (value) {
    if (value.length < 32) throw new Error("APP_HMAC_SECRET must be at least 32 characters.");
    return value;
  }
  if (isDeployment(env)) {
    throw new Error(
      "Missing environment variable APP_HMAC_SECRET on a deployment. See .env.example.",
    );
  }
  return LOCAL_HMAC_SECRET;
}

export type TokenSubject = { id: string; tokenVersion: number };

function derive(label: string, subject: TokenSubject, secret: string): string {
  return createHmac("sha256", secret)
    .update(`${label}:v1:${subject.id}:${subject.tokenVersion}`)
    .digest("base64url");
}

/** The token in the `leal_ck_<reference>` cookie: save details, pay, cancel, read the status. */
export function checkoutToken(subject: TokenSubject, secret: string = appHmacSecret()): string {
  return derive("checkout-cookie", subject, secret);
}

/** The token in the shareable booking link: view the booking page only. */
export function linkToken(subject: TokenSubject, secret: string = appHmacSecret()): string {
  return derive("booking-link", subject, secret);
}

/**
 * The cancel URL's proof (G1 review 2026-10-11): only the payment's own cancel return, which XPay
 * sends the tourist to, may make the server settle it from a page load. A link from another site
 * cannot know it, so it cannot cancel someone's open payment.
 */
export function paymentCancelToken(paymentId: string, secret: string = appHmacSecret()): string {
  return createHmac("sha256", secret).update(`payment-cancel:v1:${paymentId}`).digest("base64url");
}

/** Constant time comparison; a missing or wrong length value is simply false. */
export function tokenMatches(expected: string, given: string | null | undefined): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * One cookie per booking, so two reservations in one browser never overwrite each other. On
 * deployments the `__Host-` prefix makes the browser refuse one set by any other host or path (G1
 * review 2026-10-11); local http runs keep the plain name.
 */
export function checkoutCookieName(reference: string, env: Env = process.env): string {
  return `${isDeployment(env) ? "__Host-" : ""}leal_ck_${reference}`;
}

/**
 * The booking page's view cookie: the link token, moved out of the URL by
 * `/bookings/<reference>/open` so no recorded page address ever carries it (G1 review 2026-10-11).
 * It can only view, like the link it came from.
 */
export function viewCookieName(reference: string, env: Env = process.env): string {
  return `${isDeployment(env) ? "__Host-" : ""}leal_bv_${reference}`;
}
