import { STALE_CREATED_SECONDS } from "./timing";

// Booking states (rule 5: the brief's seven only). "Expired" is never stored (spec 0004 AC-16): a
// hold or an open payment whose `hold_expires_at` has passed simply stops counting, and screens
// label it "Expired".

export const BOOKING_STATUSES = [
  "CHECKOUT_HOLD",
  "PAYMENT_PENDING",
  "CONFIRMED",
  "COMPLETED",
  "CUSTOMER_CANCELLED",
  "AGENCY_CANCELLED",
  "ADMIN_CANCELLED",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** What screens show: the stored state, or `EXPIRED` for a hold whose time has passed. */
export type DisplayStatus = BookingStatus | "EXPIRED";

export function isHoldStatus(status: string): boolean {
  return status === "CHECKOUT_HOLD" || status === "PAYMENT_PENDING";
}

export function isHoldActive(
  status: string,
  holdExpiresAt: string,
  now: Date = new Date(),
): boolean {
  return isHoldStatus(status) && Date.parse(holdExpiresAt) > now.getTime();
}

export function displayStatus(
  status: BookingStatus,
  holdExpiresAt: string,
  now: Date = new Date(),
): DisplayStatus {
  return isHoldStatus(status) && !isHoldActive(status, holdExpiresAt, now) ? "EXPIRED" : status;
}

export function isCancelledStatus(status: string): boolean {
  return status.endsWith("_CANCELLED");
}

/** A payment as screens and routes see it: its state and when it was created. */
export type PaymentLike = { status: string; createdAt: string };

/**
 * A payment still in flight: on the provider's page (`PENDING`), or being created (`CREATED`) for
 * less than STALE_CREATED_SECONDS. A `CREATED` payment older than that was left by a crash between
 * creating it and its session; the next attempt or cancel fails it (spec 0004 AC-21).
 */
export function isOpenPayment(payment: PaymentLike, now: number = Date.now()): boolean {
  if (payment.status === "PENDING") return true;
  return (
    payment.status === "CREATED" &&
    now - Date.parse(payment.createdAt) < STALE_CREATED_SECONDS * 1000
  );
}

/**
 * AC-16 with AC-24, AC-27: the tourist is told the reservation expired only when the hold ended and
 * no payment is open. While one is, the provider decides the outcome (a late payment confirms when
 * the seats are still free, else it is refunded), so screens keep waiting for it instead.
 */
export function holdEndedWithoutPayment(
  status: string,
  holdExpiresAt: string,
  latestPayment: PaymentLike | undefined,
  now: number = Date.now(),
): boolean {
  if (!isHoldStatus(status) || isHoldActive(status, holdExpiresAt, new Date(now))) return false;
  return !(latestPayment && isOpenPayment(latestPayment, now));
}
