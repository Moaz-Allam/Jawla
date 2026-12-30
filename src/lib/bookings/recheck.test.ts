import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./supabase-mock.test-helper";

// Spec 0004 AC-24 and AC-30: the 10 minute recheck. Every item goes through the same functions as a
// webhook; a refund request is retried with the same key only within XPay's 24 hours, after listing
// XPay's refunds first, and then a person takes over.

const db = createSupabaseMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const sendBookingEmails = vi.fn(async () => 1);
const sendOpsAlert = vi.fn(async () => {});
const sendRecheckSummary = vi.fn(async () => {});
vi.mock("./notifications", () => ({ sendBookingEmails, sendOpsAlert, sendRecheckSummary }));
const lookupAndApply = vi.fn(async () => "noop");
const requestRefund = vi.fn(async () => "requested");
const applyRefundResult = vi.fn(async () => ({ outcome: "recorded", bookingId: "b1" }));
const refundFailed = vi.fn(async () => {});
vi.mock("./payment-flow", () => ({
  lookupAndApply,
  requestRefund,
  applyRefundResult,
  refundFailed,
}));
const emailStatus = vi.fn(() => ({ on: true, ops: true }));
vi.mock("@/lib/email", () => ({ emailStatus }));
const provider = {
  name: "fake" as const,
  getRefund: vi.fn(),
  listRefunds: vi.fn(async (sessionId: string): Promise<unknown[]> => {
    void sessionId;
    return [];
  }),
};
vi.mock("@/lib/payments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/payments")>()),
  getPaymentProvider: () => provider,
}));

const { cronAuthorized, cronSecret, paymentLookupDue, runRecheck } = await import("./recheck");

const NOW = new Date("2026-10-11T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

/** The run reads, in order: pending payments, failed payments, accepted refunds, unrequested refunds, the booking lists: confirmed, custom trips whose agency was not told, refunded. */
function queueRun(rows: {
  pending?: unknown[];
  failed?: unknown[];
  accepted?: unknown[];
  unrequested?: unknown[];
  confirmed?: unknown[];
  agencies?: unknown[];
  refunded?: unknown[];
}) {
  db.queue("payments", rows.pending ?? [], rows.failed ?? []);
  db.queue("refunds", rows.accepted ?? [], rows.unrequested ?? []);
  db.queue("bookings", rows.confirmed ?? [], rows.refunded ?? [], [], rows.agencies ?? []);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
});
afterEach(() => vi.unstubAllEnvs());

describe("cron auth", () => {
  it("accepts only the exact bearer secret", () => {
    const secret = "s".repeat(32);
    expect(cronAuthorized(`Bearer ${secret}`, secret)).toBe(true);
    expect(cronAuthorized(`Bearer ${secret}x`, secret)).toBe(false);
    expect(cronAuthorized(secret, secret)).toBe(false);
    expect(cronAuthorized(null, secret)).toBe(false);
    expect(cronAuthorized(`Bearer ${secret}`, null)).toBe(false);
  });

  it("fails closed on a deployment without CRON_SECRET, refuses everyone locally (AC-35)", () => {
    expect(cronSecret({})).toBeNull();
    expect(() => cronSecret({ VERCEL_ENV: "production" })).toThrow(/CRON_SECRET/);
    expect(() => cronSecret({ CRON_SECRET: "short" })).toThrow(/16/);
    expect(cronSecret({ CRON_SECRET: "x".repeat(16) })).toBe("x".repeat(16));
  });
});

describe("runRecheck (AC-30)", () => {
  it("asks about stale pending and self failed payments through the webhook's path", async () => {
    const pendingRow = (id: string) => ({
      id,
      status: "PENDING",
      created_at: hoursAgo(1),
      failed_at: null,
      last_checked_at: null,
    });
    queueRun({
      pending: [pendingRow("p1"), pendingRow("p2")],
      failed: [
        {
          id: "p3",
          status: "FAILED",
          created_at: hoursAgo(2),
          failed_at: hoursAgo(1),
          last_checked_at: null,
        },
        // Already looked at after failing, and not yet 24 hours old: XPay is not asked (spec 0015).
        {
          id: "p4",
          status: "FAILED",
          created_at: hoursAgo(3),
          failed_at: hoursAgo(2),
          last_checked_at: hoursAgo(1),
        },
      ],
    });
    lookupAndApply
      .mockResolvedValueOnce("confirmed")
      .mockResolvedValueOnce("failed")
      .mockResolvedValueOnce("refund_needed");
    const summary = await runRecheck(NOW);
    // Throttled lookups: the claim stamps last_checked_at (spec 0015 AC-3).
    expect(lookupAndApply.mock.calls).toEqual([["p1"], ["p2"], ["p3"]]);
    expect(summary).toMatchObject({
      payments_checked: 3,
      payments_confirmed: 1,
      payments_failed: 1,
      refunds_started: 1,
    });
    expect(sendRecheckSummary).toHaveBeenCalledWith(
      expect.objectContaining({ payments_confirmed: 1, payments_failed: 1, refunds_started: 1 }),
      "2026-10-11T12:00",
    );
  });

  it("records refunds XPay completed and alerts on ones it failed", async () => {
    const refund = (id: string, lastErrorAt: string | null = null) => ({
      id,
      provider_refund_id: `re_${id}`,
      last_error_at: lastErrorAt,
      amount_piasters: 600_000,
      currency: "EGP",
      booking: { reference: "BK-7KQ2MX" },
      payment: { provider: "fake", provider_payment_id: "pi_1" },
    });
    queueRun({ accepted: [refund("r1"), refund("r2")] });
    provider.getRefund
      .mockResolvedValueOnce({ refundId: "re_r1", status: "succeeded" })
      .mockResolvedValueOnce({ refundId: "re_r2", status: "failed" });
    const summary = await runRecheck(NOW);
    expect(applyRefundResult).toHaveBeenCalledWith({
      provider: "fake",
      providerRefundId: "re_r1",
      paymentIntentId: "pi_1",
      succeeded: true,
      event: null,
    });
    expect(refundFailed).toHaveBeenCalledWith(
      "r2",
      "BK-7KQ2MX",
      { amountPiasters: 600_000, currency: "EGP" },
      "provider_failed",
    );
    expect(summary).toMatchObject({ refunds_recorded: 1, refunds_failed: 1 });
  });

  const unrequested = (
    requestedAt: string | null,
    lastErrorAt: string | null = null,
    createdAt: string = hoursAgo(1),
  ) => ({
    id: "r9",
    requested_at: requestedAt,
    created_at: createdAt,
    last_error_at: lastErrorAt,
    amount_piasters: 600_000,
    currency: "EGP",
    booking: { reference: "BK-7KQ2MX" },
    payment: { provider: "fake", provider_session_id: "cs_1", provider_payment_id: "pi_1" },
  });

  it("requests a refund with no recorded request, after looking at XPay first (G1 review)", async () => {
    queueRun({ unrequested: [unrequested(null)] });
    const summary = await runRecheck(NOW);
    expect(provider.listRefunds).toHaveBeenCalledWith("cs_1");
    expect(requestRefund).toHaveBeenCalledWith("r9");
    expect(summary.refunds_requested).toBe(1);
  });

  it("counts the 24 hour window from creation when no request was ever recorded", async () => {
    queueRun({ unrequested: [unrequested(null, null, hoursAgo(25))] });
    const summary = await runRecheck(NOW);
    expect(requestRefund).not.toHaveBeenCalled();
    expect(summary.refunds_stuck).toBe(1);
  });

  it("lists XPay's refunds before asking again, and records one it finds", async () => {
    queueRun({ unrequested: [unrequested(hoursAgo(1))] });
    provider.listRefunds.mockResolvedValueOnce([
      { refundId: "re_found", status: "pending", paymentIntentId: "pi_1", amount: null },
    ]);
    await runRecheck(NOW);
    expect(provider.listRefunds).toHaveBeenCalledWith("cs_1");
    expect(applyRefundResult).toHaveBeenCalledWith(
      expect.objectContaining({ providerRefundId: "re_found", succeeded: false }),
    );
    expect(requestRefund).not.toHaveBeenCalled();
  });

  it("asks again with the same key when XPay has none, within 24 hours", async () => {
    queueRun({ unrequested: [unrequested(hoursAgo(23))] });
    await runRecheck(NOW);
    expect(requestRefund).toHaveBeenCalledWith("r9");
  });

  it("stops after 24 hours and asks a person to refund by hand (AC-24)", async () => {
    queueRun({ unrequested: [unrequested(hoursAgo(25))] });
    const summary = await runRecheck(NOW);
    expect(requestRefund).not.toHaveBeenCalled();
    expect(provider.listRefunds).not.toHaveBeenCalled();
    expect(summary.refunds_stuck).toBe(1);
    expect(sendOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "refund_stuck", reference: "BK-7KQ2MX" }),
      "r9:refund_stuck",
    );
  });

  it("alerts once for a stuck refund; later runs stay quiet (review 2026-10-11)", async () => {
    queueRun({ unrequested: [unrequested(hoursAgo(26), hoursAgo(1))] });
    const summary = await runRecheck(NOW);
    expect(summary.refunds_stuck).toBe(0);
    expect(sendOpsAlert).not.toHaveBeenCalled();
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("marks the first stuck alert so it is not repeated, and sends no summary for alerts", async () => {
    queueRun({ unrequested: [unrequested(hoursAgo(25))] });
    await runRecheck(NOW);
    expect(db.calls("refund_request_failed")).toEqual([{ p_refund_id: "r9" }]);
    expect(sendRecheckSummary).not.toHaveBeenCalled();
  });

  it("does not repeat a failed refund alert XPay already reported", async () => {
    const accepted = {
      id: "r1",
      provider_refund_id: "re_r1",
      last_error_at: hoursAgo(2),
      amount_piasters: 600_000,
      currency: "EGP",
      booking: { reference: "BK-7KQ2MX" },
      payment: { provider: "fake", provider_payment_id: "pi_1" },
    };
    queueRun({ accepted: [accepted] });
    provider.getRefund.mockResolvedValueOnce({ refundId: "re_r1", status: "failed" });
    await runRecheck(NOW);
    expect(refundFailed).not.toHaveBeenCalled();
  });

  it("adopts only a provider refund for exactly the captured amount", async () => {
    queueRun({ unrequested: [unrequested(hoursAgo(1))] });
    provider.listRefunds.mockResolvedValueOnce([
      {
        refundId: "re_partial",
        status: "succeeded",
        paymentIntentId: "pi_1",
        amount: { amountPiasters: 100_000, currency: "EGP" },
      },
    ]);
    await runRecheck(NOW);
    expect(applyRefundResult).not.toHaveBeenCalled();
    expect(requestRefund).toHaveBeenCalledWith("r9");
  });

  it("skips email retries while email is off", async () => {
    emailStatus.mockReturnValueOnce({ on: false, ops: false });
    queueRun({ confirmed: [{ id: "b1" }] });
    await runRecheck(NOW);
    expect(sendBookingEmails).not.toHaveBeenCalled();
  });

  it("sends emails still due, and stays quiet when nothing changed", async () => {
    queueRun({ confirmed: [{ id: "b1" }], refunded: [{ id: "b2" }] });
    const summary = await runRecheck(NOW);
    expect(sendBookingEmails.mock.calls).toEqual([["b1"], ["b2"]]);
    expect(summary.emails_sent).toBe(2);
    expect(sendRecheckSummary).not.toHaveBeenCalled();
  });
});

it("tries again to tell an agency that its custom trip was booked (spec 0033 AC-22)", async () => {
  queueRun({ agencies: [{ id: "b3", trip: { status: "private" } }] });
  await runRecheck(NOW);
  expect(sendBookingEmails.mock.calls).toEqual([["b3"]]);
});

describe("paymentLookupDue (spec 0015: no polling)", () => {
  const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

  it("looks up a self failed payment on the first run and once 24 hours later, never in between (AC-1)", () => {
    const failed = { status: "FAILED", created_at: minutesAgo(60), failed_at: minutesAgo(10) };
    expect(paymentLookupDue({ ...failed, last_checked_at: null }, NOW)).toBe(true);
    // Checked before it failed (the return page) still counts as never checked since.
    expect(paymentLookupDue({ ...failed, last_checked_at: minutesAgo(30) }, NOW)).toBe(true);
    expect(paymentLookupDue({ ...failed, last_checked_at: minutesAgo(5) }, NOW)).toBe(false);
    const dayOld = { status: "FAILED", created_at: hoursAgo(26), failed_at: hoursAgo(25) };
    expect(paymentLookupDue({ ...dayOld, last_checked_at: hoursAgo(24.9) }, NOW)).toBe(true);
    expect(paymentLookupDue({ ...dayOld, last_checked_at: minutesAgo(30) }, NOW)).toBe(false);
    // 23 hours after failing, after the first look: not due.
    const young = { status: "FAILED", created_at: hoursAgo(24), failed_at: hoursAgo(23) };
    expect(paymentLookupDue({ ...young, last_checked_at: hoursAgo(22.9) }, NOW)).toBe(false);
  });

  it("looks up a stale pending payment once after its session ended, then every 6 hours (AC-2)", () => {
    const pending = { status: "PENDING", created_at: hoursAgo(8), failed_at: null };
    expect(paymentLookupDue({ ...pending, last_checked_at: null }, NOW)).toBe(true);
    // Last checked while the session was still open (the return page): due.
    expect(paymentLookupDue({ ...pending, last_checked_at: hoursAgo(7.9) }, NOW)).toBe(true);
    expect(paymentLookupDue({ ...pending, last_checked_at: hoursAgo(5) }, NOW)).toBe(false);
    expect(paymentLookupDue({ ...pending, last_checked_at: hoursAgo(6) }, NOW)).toBe(true);
  });

  it("never looks up a payment in another state", () => {
    expect(
      paymentLookupDue(
        { status: "PAID", created_at: hoursAgo(2), failed_at: null, last_checked_at: null },
        NOW,
      ),
    ).toBe(false);
  });
});
