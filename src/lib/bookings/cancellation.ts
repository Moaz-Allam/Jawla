// Admin cancel rules (spec 0009 AC-11). Pure: the page shows the outcome with these, and passes the
// percent back so `api.admin_cancel_booking` can refuse `outcome_changed` when its own computation
// (the same rule with clock_timestamp()) differs.

export const CANCEL_INITIATORS = ["customer", "agency", "admin"] as const;
export type CancelInitiator = (typeof CANCEL_INITIATORS)[number];

/** The booking state each initiator's cancel leaves (brief §20). */
export const CANCELLED_STATUS: Record<
  CancelInitiator,
  "CUSTOMER_CANCELLED" | "AGENCY_CANCELLED" | "ADMIN_CANCELLED"
> = {
  customer: "CUSTOMER_CANCELLED",
  agency: "AGENCY_CANCELLED",
  admin: "ADMIN_CANCELLED",
};

/**
 * The last moment a tourist cancel still refunds in full: departure minus the booking's snapshotted
 * free cancellation hours (strictly before it counts). The booking page shows it in Egypt time (spec
 * 0013 round 4, AC-19).
 */
export function freeCancellationDeadline(departsAt: string, freeCancellationHours: number): Date {
  return new Date(Date.parse(departsAt) - freeCancellationHours * 60 * 60 * 1000);
}

/** Whether a tourist cancel would still refund in full at `now` (the same strict line). */
export function isFreeCancellationOpen(deadline: Date, now: Date = new Date()): boolean {
  return now.getTime() < deadline.getTime();
}

/**
 * Brief §19: a customer cancel strictly earlier than `departsAt` minus the booking's free
 * cancellation hours refunds in full ("more than 24 hours", so exactly at the line is no refund),
 * later refunds nothing unless the admin ticks "Refund in full anyway"; an agency or Leal cancel
 * always refunds in full. Spec 0019 and Terms 16.5: a customer cancel that confirms an open request
 * counts from `askedAt`, when the request arrived (the database does the same).
 */
export function refundPercent(input: {
  initiator: CancelInitiator;
  departsAt: string;
  freeCancellationHours: number;
  fullRefund: boolean;
  now?: Date;
  askedAt?: string | null;
}): 0 | 100 {
  if (input.initiator !== "customer") return 100;
  const line = freeCancellationDeadline(input.departsAt, input.freeCancellationHours).getTime();
  const now = (input.now ?? new Date()).getTime();
  const at = input.askedAt ? Math.min(now, Date.parse(input.askedAt)) : now;
  if (at < line) return 100;
  return input.fullRefund ? 100 : 0;
}

export type PaymentForCancel = {
  id: string;
  status: string;
  paidAt: string | null;
  /** The reason of the refund on this payment, when it has one. */
  refundReason: string | null;
};

/**
 * AC-11: the booking's PAID payment, else its REFUND_PENDING or REFUNDED payment whose refund is not
 * a duplicate payment refund; the earliest paid first, as the database picks it.
 */
export function confirmingPayment<T extends PaymentForCancel>(payments: readonly T[]): T | null {
  const byPaid = [...payments].sort(
    (a, b) =>
      (a.paidAt ?? "").localeCompare(b.paidAt ?? "") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return (
    byPaid.find((payment) => payment.status === "PAID") ??
    byPaid.find(
      (payment) =>
        (payment.status === "REFUND_PENDING" || payment.status === "REFUNDED") &&
        payment.refundReason !== "duplicate_payment",
    ) ??
    null
  );
}

/** A confirmed booking is cancellable until departure + 24 hours (AC-11). */
export function isCancellable(status: string, departsAt: string, now: Date = new Date()): boolean {
  return status === "CONFIRMED" && now.getTime() < Date.parse(departsAt) + 24 * 60 * 60 * 1000;
}

/**
 * Spec 0019 AC-12, AC-13: a tourist may ask to cancel a confirmed booking until it departs. The same
 * rule as `private.create_cancellation_request` (`booking_not_cancellable`), which decides.
 */
export function canRequestCancellation(
  status: string,
  departsAt: string,
  now: Date = new Date(),
): boolean {
  return status === "CONFIRMED" && now.getTime() < Date.parse(departsAt);
}
