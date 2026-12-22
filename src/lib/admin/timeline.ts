// Admin dashboard plan, "Booking detail": what happened to a booking, in order, from the
// timestamps the booking, its payments, refunds, requests, and settlement already carry. Pure.

export type TimelineEvent = {
  /** Instant (ISO) or, for a payout date, a Cairo date `YYYY-MM-DD`. */
  at: string;
  kind:
    | "created"
    | "paymentStarted"
    | "paid"
    | "paymentFailed"
    | "confirmed"
    | "requested"
    | "requestDecided"
    | "cancelled"
    | "refundRequested"
    | "refunded"
    | "eligible"
    | "settled"
    | "departs";
  /** Extra words for the label: a failure reason, who cancelled, a request's answer. */
  detail?: string;
  /** Still to come (a departure or payout date ahead). */
  upcoming: boolean;
};

export type TimelineInput = {
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  departsAt: string;
  payments: {
    createdAt: string;
    paidAt: string | null;
    failedAt: string | null;
    failureReason: string | null;
  }[];
  refunds: { createdAt: string; refundedAt: string | null }[];
  requests: { createdAt: string; decidedAt: string | null; status: string }[];
  settlement: { eligibleAt: string; paidOn: string | null; status: string } | null;
};

/** Every event, oldest first; ties keep the order a booking moves through. */
export function bookingTimeline(input: TimelineInput, now: Date = new Date()): TimelineEvent[] {
  const events: Omit<TimelineEvent, "upcoming">[] = [{ at: input.createdAt, kind: "created" }];
  for (const payment of input.payments) {
    events.push({ at: payment.createdAt, kind: "paymentStarted" });
    if (payment.paidAt) events.push({ at: payment.paidAt, kind: "paid" });
    if (payment.failedAt) {
      events.push({
        at: payment.failedAt,
        kind: "paymentFailed",
        detail: payment.failureReason ?? undefined,
      });
    }
  }
  if (input.confirmedAt) events.push({ at: input.confirmedAt, kind: "confirmed" });
  for (const request of input.requests) {
    events.push({ at: request.createdAt, kind: "requested" });
    if (request.decidedAt) {
      events.push({ at: request.decidedAt, kind: "requestDecided", detail: request.status });
    }
  }
  if (input.cancelledAt) {
    events.push({
      at: input.cancelledAt,
      kind: "cancelled",
      detail: input.cancelledBy ?? undefined,
    });
  }
  for (const refund of input.refunds) {
    events.push({ at: refund.createdAt, kind: "refundRequested" });
    if (refund.refundedAt) events.push({ at: refund.refundedAt, kind: "refunded" });
  }
  if (input.settlement && input.settlement.status !== "HELD") {
    events.push({ at: input.settlement.eligibleAt, kind: "eligible" });
  }
  if (input.settlement?.paidOn) events.push({ at: input.settlement.paidOn, kind: "settled" });
  // A booking that never went through has no trip to show.
  if (input.confirmedAt) events.push({ at: input.departsAt, kind: "departs" });

  const order = new Map(
    [
      "created",
      "paymentStarted",
      "paymentFailed",
      "paid",
      "confirmed",
      "requested",
      "requestDecided",
      "cancelled",
      "refundRequested",
      "refunded",
      "eligible",
      "departs",
      "settled",
    ].map((kind, index) => [kind, index]),
  );
  const instant = (at: string) => Date.parse(at.length === 10 ? `${at}T12:00:00Z` : at);
  return events
    .map((event, index) => ({ event, index }))
    .sort(
      (a, b) =>
        instant(a.event.at) - instant(b.event.at) ||
        order.get(a.event.kind)! - order.get(b.event.kind)! ||
        a.index - b.index,
    )
    .map(({ event }) => ({ ...event, upcoming: instant(event.at) > now.getTime() }));
}
