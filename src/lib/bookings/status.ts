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
