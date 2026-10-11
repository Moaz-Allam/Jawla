import { describe, expect, it } from "vitest";
import { holdEndedWithoutPayment, isOpenPayment } from "./status";
import { STALE_CREATED_SECONDS } from "./timing";

// Spec 0004 AC-16, AC-21, AC-24, AC-27: when a payment counts as still in flight, and when the
// tourist may be told the reservation expired.

const NOW = Date.parse("2026-10-11T12:00:00Z");
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();
const inFuture = new Date(NOW + 60_000).toISOString();
const inPast = new Date(NOW - 60_000).toISOString();

describe("isOpenPayment", () => {
  it("counts a payment on the provider's page as open, whatever its age", () => {
    expect(isOpenPayment({ status: "PENDING", createdAt: ago(3600) }, NOW)).toBe(true);
  });

  it("counts a CREATED payment as open only while it is young (AC-21)", () => {
    expect(isOpenPayment({ status: "CREATED", createdAt: ago(5) }, NOW)).toBe(true);
    expect(isOpenPayment({ status: "CREATED", createdAt: ago(STALE_CREATED_SECONDS) }, NOW)).toBe(
      false,
    );
  });

  it("never counts a settled payment", () => {
    for (const status of ["PAID", "FAILED", "REFUND_PENDING", "REFUNDED"]) {
      expect(isOpenPayment({ status, createdAt: ago(1) }, NOW)).toBe(false);
    }
  });
});

describe("holdEndedWithoutPayment", () => {
  const pending = { status: "PENDING", createdAt: ago(700) };

  it("is false while the hold lasts", () => {
    expect(holdEndedWithoutPayment("CHECKOUT_HOLD", inFuture, undefined, NOW)).toBe(false);
  });

  it("is true once the hold ended with no payment, or only a failed one (AC-16)", () => {
    expect(holdEndedWithoutPayment("CHECKOUT_HOLD", inPast, undefined, NOW)).toBe(true);
    expect(
      holdEndedWithoutPayment(
        "CHECKOUT_HOLD",
        inPast,
        { status: "FAILED", createdAt: ago(700) },
        NOW,
      ),
    ).toBe(true);
  });

  it("is false after the hold ended while a payment is still open: the provider decides (AC-24)", () => {
    expect(holdEndedWithoutPayment("PAYMENT_PENDING", inPast, pending, NOW)).toBe(false);
  });

  it("is true when the only open looking payment was left CREATED by a crash (AC-21)", () => {
    const stale = { status: "CREATED", createdAt: ago(STALE_CREATED_SECONDS + 1) };
    expect(holdEndedWithoutPayment("PAYMENT_PENDING", inPast, stale, NOW)).toBe(true);
  });

  it("is false for bookings that are no longer holds", () => {
    expect(holdEndedWithoutPayment("CONFIRMED", inPast, undefined, NOW)).toBe(false);
    expect(holdEndedWithoutPayment("ADMIN_CANCELLED", inPast, undefined, NOW)).toBe(false);
  });
});
