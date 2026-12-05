import { describe, expect, it } from "vitest";
import { freeCancellationDeadline, isFreeCancellationOpen, refundPercent } from "./cancellation";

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
