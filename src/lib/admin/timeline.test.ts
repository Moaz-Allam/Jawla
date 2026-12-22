import { describe, expect, it } from "vitest";
import { bookingTimeline } from "./timeline";

describe("bookingTimeline", () => {
  const now = new Date("2026-12-22T12:00:00Z");

  it("orders what happened and marks what is still to come", () => {
    const events = bookingTimeline(
      {
        createdAt: "2026-12-01T10:00:00Z",
        confirmedAt: "2026-12-01T10:05:00Z",
        cancelledAt: "2026-12-03T09:00:00Z",
        cancelledBy: "customer",
        departsAt: "2026-12-30T06:00:00Z",
        payments: [
          {
            createdAt: "2026-12-01T10:01:00Z",
            paidAt: null,
            failedAt: "2026-12-01T10:02:00Z",
            failureReason: "provider_failed",
          },
          {
            createdAt: "2026-12-01T10:03:00Z",
            paidAt: "2026-12-01T10:05:00Z",
            failedAt: null,
            failureReason: null,
          },
        ],
        refunds: [{ createdAt: "2026-12-03T09:00:00Z", refundedAt: "2026-12-04T09:00:00Z" }],
        requests: [
          {
            createdAt: "2026-12-02T09:00:00Z",
            decidedAt: "2026-12-03T09:00:00Z",
            status: "APPROVED",
          },
        ],
        settlement: { eligibleAt: "2026-12-29T06:00:00Z", paidOn: null, status: "HELD" },
      },
      now,
    );
    expect(events.map((e) => [e.kind, e.detail ?? null, e.upcoming])).toEqual([
      ["created", null, false],
      ["paymentStarted", null, false],
      ["paymentFailed", "provider_failed", false],
      ["paymentStarted", null, false],
      ["paid", null, false],
      ["confirmed", null, false],
      ["requested", null, false],
      ["requestDecided", "APPROVED", false],
      ["cancelled", "customer", false],
      ["refundRequested", null, false],
      ["refunded", null, false],
      ["departs", null, true],
    ]);
  });

  it("shows a payout ahead and leaves the departure out of a hold that never paid", () => {
    const paidOut = bookingTimeline(
      {
        createdAt: "2026-12-01T10:00:00Z",
        confirmedAt: "2026-12-01T10:05:00Z",
        cancelledAt: null,
        cancelledBy: null,
        departsAt: "2026-12-10T06:00:00Z",
        payments: [],
        refunds: [],
        requests: [],
        settlement: { eligibleAt: "2026-12-09T06:00:00Z", paidOn: "2026-12-12", status: "SETTLED" },
      },
      now,
    );
    expect(paidOut.map((e) => e.kind)).toEqual([
      "created",
      "confirmed",
      "eligible",
      "departs",
      "settled",
    ]);
    const hold = bookingTimeline(
      {
        createdAt: "2026-12-01T10:00:00Z",
        confirmedAt: null,
        cancelledAt: null,
        cancelledBy: null,
        departsAt: "2026-12-10T06:00:00Z",
        payments: [],
        refunds: [],
        requests: [],
        settlement: null,
      },
      now,
    );
    expect(hold.map((e) => e.kind)).toEqual(["created"]);
  });
});
