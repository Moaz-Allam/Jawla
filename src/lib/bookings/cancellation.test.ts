import { describe, expect, it } from "vitest";
import {
  canRequestCancellation,
  freeCancellationDeadline,
  isFreeCancellationOpen,
  refundPercent,
} from "./cancellation";

describe("freeCancellationDeadline (spec 0013 AC-19)", () => {
  it("is the departure minus the snapshotted hours", () => {
    expect(freeCancellationDeadline("2026-12-14T05:00:00Z", 24).toISOString()).toBe(
      "2026-12-13T05:00:00.000Z",
    );
    expect(freeCancellationDeadline("2026-12-14T05:00:00Z", 48).toISOString()).toBe(
      "2026-12-12T05:00:00.000Z",
    );
  });

  it("is the same line the refund rule uses", () => {
    const departsAt = "2026-12-14T05:00:00Z";
    const line = freeCancellationDeadline(departsAt, 24);
    const at = (ms: number) =>
      refundPercent({
        initiator: "customer",
        departsAt,
        freeCancellationHours: 24,
        fullRefund: false,
        now: new Date(line.getTime() + ms),
      });
    expect(at(-1)).toBe(100);
    expect(at(0)).toBe(0);
    expect(isFreeCancellationOpen(line, new Date(line.getTime() - 1))).toBe(true);
    expect(isFreeCancellationOpen(line, line)).toBe(false);
  });
});

describe("canRequestCancellation (spec 0019 AC-12)", () => {
  const departs = "2026-12-20T05:00:00Z";
  it("allows a confirmed booking until it departs, as the database does", () => {
    expect(canRequestCancellation("CONFIRMED", departs, new Date("2026-12-20T04:59:59Z"))).toBe(
      true,
    );
    expect(canRequestCancellation("CONFIRMED", departs, new Date(departs))).toBe(false);
    for (const status of ["CHECKOUT_HOLD", "COMPLETED", "CUSTOMER_CANCELLED", "ADMIN_CANCELLED"]) {
      expect(canRequestCancellation(status, departs, new Date("2026-12-01T00:00:00Z"))).toBe(false);
    }
  });
});

describe("refundPercent with an open request (spec 0019, Terms 16.5)", () => {
  const departsAt = "2026-12-14T05:00:00Z";
  const line = freeCancellationDeadline(departsAt, 24).getTime();
  const rule = {
    initiator: "customer" as const,
    departsAt,
    freeCancellationHours: 24,
    fullRefund: false,
    now: new Date(line + 60 * 60 * 1000),
  };

  it("counts from when the request arrived, not when the admin confirms", () => {
    expect(refundPercent(rule)).toBe(0);
    expect(refundPercent({ ...rule, askedAt: new Date(line - 1).toISOString() })).toBe(100);
    expect(refundPercent({ ...rule, askedAt: new Date(line).toISOString() })).toBe(0);
  });

  it("never counts a request time later than now, and leaves agency and Leal cancels at 100", () => {
    const early = { ...rule, now: new Date(line - 1000) };
    expect(refundPercent({ ...early, askedAt: new Date(line + 1000).toISOString() })).toBe(100);
    expect(refundPercent({ ...rule, initiator: "agency", askedAt: null })).toBe(100);
    expect(refundPercent({ ...rule, fullRefund: true, askedAt: null })).toBe(100);
  });
});
