import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./supabase-mock.test-helper";

// Spec 0004 AC-21 to AC-27, AC-30: the server side payment flow. The database decides every state
// change (pgTAP 050 and 051 prove that); these tests prove the server passes verified facts only,
// settles an open payment before acting, refunds what it must, and never lets outside work undo the
// database.

const db = createSupabaseMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));

const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const captureServerEvent = vi.fn(async () => {});
vi.mock("@/lib/observability/server-analytics", () => ({ captureServerEvent }));
const sendBookingEmails = vi.fn(async () => 0);
const sendOpsAlert = vi.fn(async () => {});
const sendDuplicateRefundNotice = vi.fn(async () => {});
vi.mock("./notifications", () => ({ sendBookingEmails, sendOpsAlert, sendDuplicateRefundNotice }));

const provider = {
  name: "fake" as const,
  createCheckout: vi.fn(),
  expireCheckout: vi.fn(async () => ({ expired: true })),
  getCheckout: vi.fn(),
  refund: vi.fn(),
  getRefund: vi.fn(),
  listRefunds: vi.fn(),
  verifyCallback: vi.fn(),
};
vi.mock("@/lib/payments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/payments")>()),
  getPaymentProvider: () => provider,
}));

const flow = await import("./payment-flow");

const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const PAYMENT_ID = "a0000000-0000-4000-8000-000000000001";
const REFUND_ID = "c0000000-0000-4000-8000-000000000001";
const SESSION = "cs_fake_1";

function applied(overrides: Record<string, unknown> = {}) {
  return {
    data: [
      {
        outcome: "confirmed",
        booking_id: BOOKING_ID,
        payment_id: PAYMENT_ID,
        refund_id: null,
        reason: null,
        newly_confirmed: true,
        trip_hidden: false,
        email_confirmation_due: true,
        email_ops_due: true,
        email_refund_due: false,
        ...overrides,
      },
    ],
    error: null,
  };
}

const paidLookup = {
  sessionId: SESSION,
  status: "complete" as const,
  paid: true,
  captured: { amountPiasters: 600_000, currency: "EGP" },
  paymentIntentId: "pi_fake_1",
  chargeId: "ch_fake_1",
  paymentIdFromMetadata: PAYMENT_ID,
};

const expiredLookup = {
  ...paidLookup,
  status: "expired" as const,
  paid: false,
  captured: null,
  paymentIntentId: null,
  chargeId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  provider.expireCheckout.mockResolvedValue({ expired: true });
});

describe("handlePaymentEvent (AC-22)", () => {
  const meta = { eventId: "evt_1", eventType: "checkout.session.completed", livemode: false };

  it("applies a verified paid event with its captured amount, then does the outside work after", async () => {
    db.answerRpc("apply_payment_result", applied());
    db.queue("bookings", {
      reference: "BK-7KQ2MX",
      trip_id: "t1",
      departure_id: "d1",
      adults: 2,
      children: 0,
      total_piasters: 600_000,
      analytics_id: "ph-anon-1",
    });
    const after = await flow.handlePaymentEvent("fake", {
      ...meta,
      kind: "checkout_paid",
      sessionId: SESSION,
      paymentIdFromMetadata: PAYMENT_ID,
      captured: { amountPiasters: 600_000, currency: "EGP" },
      paymentIntentId: "pi_fake_1",
    });

    expect(db.calls("apply_payment_result")).toEqual([
      {
        p_provider: "fake",
        p_session_id: SESSION,
        p_payment_id: PAYMENT_ID,
        p_paid: true,
        p_failed_reason: null,
        p_amount_piasters: 600_000,
        p_currency: "EGP",
        p_payment_intent_id: "pi_fake_1",
        p_event_id: "evt_1",
        p_event_type: "checkout.session.completed",
        p_livemode: false,
      },
    ]);
    // Nothing outside happened before the answer.
    expect(sendBookingEmails).not.toHaveBeenCalled();
    await after!();
    // Spec 0010 AC-6: both server events, under the visitor's anonymous id.
    for (const event of ["payment_succeeded", "booking_confirmed"]) {
      expect(captureServerEvent).toHaveBeenCalledWith(
        event,
        { analyticsId: "ph-anon-1", bookingId: BOOKING_ID },
        expect.objectContaining({ booking_reference: "BK-7KQ2MX" }),
      );
    }
    expect(JSON.stringify(captureServerEvent.mock.calls)).not.toMatch(/@|\+20/);
    expect(captureServerEvent).toHaveBeenCalledTimes(2);
    expect(sendBookingEmails).toHaveBeenCalledWith(BOOKING_ID, {
      confirmation: true,
      ops: true,
      refund: false,
    });
  });

  it("also counts a booked custom trip, by its people only (spec 0033)", async () => {
    db.answerRpc("apply_payment_result", applied());
    db.queue("bookings", {
      ...{ reference: "BK-7KQ2MX", trip_id: "t1", departure_id: "d1", adults: 2, children: 1 },
      ...{ total_piasters: 600_000, analytics_id: "ph-anon-1", trip: { status: "private" } },
    });
    const after = await flow.handlePaymentEvent("fake", {
      ...meta,
      kind: "checkout_paid",
      sessionId: SESSION,
      paymentIdFromMetadata: PAYMENT_ID,
      captured: { amountPiasters: 600_000, currency: "EGP" },
      paymentIntentId: "pi_fake_1",
    });
    await after!();
    expect(captureServerEvent).toHaveBeenCalledWith(
      "custom_offer_booked",
      { analyticsId: "ph-anon-1", bookingId: BOOKING_ID },
      { adults: 2, children: 1 },
    );
  });

  it("asks the provider when a paid event shows no amount, and never confirms without one", async () => {
    provider.getCheckout.mockResolvedValue({ ...paidLookup, captured: null });
    await expect(
      flow.handlePaymentEvent("fake", {
        ...meta,
        kind: "checkout_paid",
        sessionId: SESSION,
        paymentIdFromMetadata: PAYMENT_ID,
        captured: null,
        paymentIntentId: null,
      }),
    ).rejects.toThrow(/without an amount/);
    expect(db.calls("apply_payment_result")).toHaveLength(0);
    expect(raiseAlert).toHaveBeenCalled();
  });

  it("passes the failure reason of a failed or expired session (AC-25)", async () => {
    db.answerRpc("apply_payment_result", applied({ outcome: "failed", newly_confirmed: false }));
    await flow.handlePaymentEvent("fake", {
      ...meta,
      eventType: "checkout.session.expired",
      kind: "checkout_failed",
      sessionId: SESSION,
      paymentIdFromMetadata: PAYMENT_ID,
      reason: "expired",
    });
    expect(db.calls("apply_payment_result")[0]).toMatchObject({
      p_paid: false,
      p_failed_reason: "expired",
      p_amount_piasters: null,
    });
  });

  it("records refund events by refund id or payment intent (AC-24)", async () => {
    db.answerRpc("apply_refund_result", {
      data: [{ outcome: "refunded", booking_id: BOOKING_ID }],
      error: null,
    });
    await flow.handlePaymentEvent("fake", {
      ...meta,
      eventType: "charge.refunded",
      kind: "refund_succeeded",
      refundId: null,
      paymentIntentId: "pi_fake_1",
      amount: null,
    });
    await flow.handlePaymentEvent("fake", {
      ...meta,
      eventId: "evt_2",
      eventType: "refund.created",
      kind: "refund_created",
      refundId: "re_1",
      paymentIntentId: "pi_fake_1",
      amount: { amountPiasters: 600_000, currency: "EGP" },
    });
    expect(db.calls("apply_refund_result")).toEqual([
      expect.objectContaining({
        p_provider_refund_id: null,
        p_payment_intent_id: "pi_fake_1",
        p_succeeded: true,
      }),
      expect.objectContaining({
        p_provider_refund_id: "re_1",
        p_succeeded: false,
        p_event_id: "evt_2",
      }),
    ]);
  });

  it("never records a refund below the captured amount as the full refund (G1 review)", async () => {
    db.queue("payments", { paid_amount_piasters: 600_000, paid_currency: "EGP" });
    const after = await flow.handlePaymentEvent("fake", {
      ...meta,
      eventType: "refund.created",
      kind: "refund_created",
      refundId: "re_partial",
      paymentIntentId: "pi_fake_1",
      amount: { amountPiasters: 100_000, currency: "EGP" },
    });
    expect(after).toBeNull();
    expect(db.calls("apply_refund_result")).toHaveLength(0);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Partial refund made outside the app: not recorded",
      expect.objectContaining({ refundId: "re_partial" }),
    );
  });

  it("reports an event matching no payment, so the route answers 500 and nothing is recorded", async () => {
    db.answerRpc("apply_payment_result", {
      data: null,
      error: { code: "P0001", message: "payment_not_found" },
    });
    await expect(
      flow.handlePaymentEvent("fake", {
        ...meta,
        kind: "checkout_failed",
        sessionId: SESSION,
        paymentIdFromMetadata: null,
        reason: "expired",
      }),
    ).rejects.toBeInstanceOf(flow.PaymentNotFoundError);
  });
});

describe("afterPaymentResult", () => {
  const base = {
    outcome: "refund_needed" as const,
    bookingId: BOOKING_ID,
    paymentId: PAYMENT_ID,
    refundId: REFUND_ID,
    reason: "seats_unavailable",
    newlyConfirmed: false,
    tripHidden: false,
    emails: { confirmation: false, ops: true, refund: true },
  };

  function pendingRefund(lastErrorAt: string | null = null) {
    db.queue("refunds", {
      id: REFUND_ID,
      status: "REFUND_PENDING",
      provider_refund_id: null,
      last_error_at: lastErrorAt,
      amount_piasters: 600_000,
      currency: "EGP",
      booking: { reference: "BK-7KQ2MX" },
      payment: { provider: "fake", provider_payment_id: "pi_fake_1" },
    });
  }

  it("requests the refund for exactly what was captured, keyed by our refund id", async () => {
    pendingRefund();
    db.queue("bookings", { reference: "BK-7KQ2MX" });
    provider.refund.mockResolvedValue({
      refundId: "re_1",
      status: "pending",
      paymentIntentId: "pi_fake_1",
      amount: null,
    });
    await flow.afterPaymentResult(base);
    expect(provider.refund).toHaveBeenCalledWith({
      paymentIntentId: "pi_fake_1",
      amountPiasters: 600_000,
      idempotencyKey: REFUND_ID,
    });
    expect(db.calls("refund_requested")).toEqual([
      { p_refund_id: REFUND_ID, p_provider_refund_id: "re_1" },
    ]);
    expect(sendBookingEmails).toHaveBeenCalledWith(BOOKING_ID, base.emails);
  });

  it("records a failed refund request and alerts, without throwing (AC-24)", async () => {
    pendingRefund();
    db.queue("bookings", { reference: "BK-7KQ2MX" });
    provider.refund.mockRejectedValue(new Error("XPay refund create failed: unreachable."));
    await expect(flow.afterPaymentResult(base)).resolves.toBeUndefined();
    expect(db.calls("refund_request_failed")).toEqual([{ p_refund_id: REFUND_ID }]);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Refund request failed",
      expect.objectContaining({ reference: "BK-7KQ2MX" }),
    );
    expect(sendOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "refund_failed", reference: "BK-7KQ2MX" }),
      `${REFUND_ID}:refund_failed`,
    );
    // The emails still go out.
    expect(sendBookingEmails).toHaveBeenCalled();
  });

  it("alerts only on the first failure; later retries only log (review 2026-10-11)", async () => {
    pendingRefund("2026-10-11T10:00:00Z");
    db.queue("bookings", { reference: "BK-7KQ2MX" });
    provider.refund.mockRejectedValue(new Error("XPay refund create failed: unreachable."));
    await flow.afterPaymentResult(base);
    expect(db.calls("refund_request_failed")).toEqual([{ p_refund_id: REFUND_ID }]);
    expect(raiseAlert).not.toHaveBeenCalledWith("Refund request failed", expect.anything());
    expect(sendOpsAlert).not.toHaveBeenCalled();
  });

  it("tells the tourist when a duplicate payment is refunded (AC-26)", async () => {
    pendingRefund();
    db.queue("bookings", { reference: "BK-7KQ2MX" });
    db.queue("refunds", { amount_piasters: 600_000, currency: "EGP" });
    provider.refund.mockResolvedValue({
      refundId: "re_1",
      status: "pending",
      paymentIntentId: null,
      amount: null,
    });
    await flow.afterPaymentResult({
      ...base,
      reason: "duplicate_payment",
      emails: { confirmation: false, ops: false, refund: false },
    });
    expect(sendDuplicateRefundNotice).toHaveBeenCalledWith(BOOKING_ID, REFUND_ID);
  });

  it("alerts on an amount mismatch", async () => {
    pendingRefund();
    db.queue("bookings", { reference: "BK-7KQ2MX" });
    provider.refund.mockResolvedValue({
      refundId: "re_1",
      status: "pending",
      paymentIntentId: null,
      amount: null,
    });
    await flow.afterPaymentResult({ ...base, reason: "amount_mismatch" });
    expect(raiseAlert).toHaveBeenCalledWith(
      "Paid amount differs from the booking: refunding",
      expect.objectContaining({ reference: "BK-7KQ2MX" }),
    );
  });
});

describe("settleOpenPayment (AC-16, AC-21, AC-25)", () => {
  it("does nothing without an open payment", async () => {
    db.queue("payments", null);
    expect(await flow.settleOpenPayment(BOOKING_ID, "replaced")).toBe("none");
    expect(provider.expireCheckout).not.toHaveBeenCalled();
  });

  it("waits for a payment another request is still creating", async () => {
    db.queue("payments", {
      id: PAYMENT_ID,
      status: "CREATED",
      provider: "fake",
      provider_session_id: null,
      created_at: new Date(Date.now() - 5_000).toISOString(),
    });
    expect(await flow.settleOpenPayment(BOOKING_ID, "replaced")).toBe("unavailable");
    expect(db.calls("checkout_payment_failed")).toHaveLength(0);
  });

  it("fails a payment a crash left CREATED, so the tourist can pay again or cancel (AC-21)", async () => {
    db.queue("payments", {
      id: PAYMENT_ID,
      status: "CREATED",
      provider: "fake",
      provider_session_id: null,
      created_at: new Date(Date.now() - 61_000).toISOString(),
    });
    db.answerRpc("checkout_payment_failed", { data: true, error: null });
    expect(await flow.settleOpenPayment(BOOKING_ID, "cancelled")).toBe("failed");
    expect(db.calls("checkout_payment_failed")).toEqual([
      { p_payment_id: PAYMENT_ID, p_reason: "provider_error" },
    ]);
    expect(provider.expireCheckout).not.toHaveBeenCalled();
  });

  it("expires, looks up, and fails the payment with the caller's reason", async () => {
    db.queue("payments", {
      id: PAYMENT_ID,
      status: "PENDING",
      provider: "fake",
      provider_session_id: SESSION,
    });
    provider.getCheckout.mockResolvedValue(expiredLookup);
    db.answerRpc("apply_payment_result", applied({ outcome: "failed", newly_confirmed: false }));
    expect(await flow.settleOpenPayment(BOOKING_ID, "cancelled")).toBe("failed");
    expect(provider.expireCheckout).toHaveBeenCalledWith(SESSION);
    expect(db.calls("apply_payment_result")[0]).toMatchObject({
      p_paid: false,
      p_failed_reason: "cancelled",
      p_event_id: null,
    });
  });

  it("says the session expired on its own when XPay refused our expire", async () => {
    db.queue("payments", {
      id: PAYMENT_ID,
      status: "PENDING",
      provider: "fake",
      provider_session_id: SESSION,
    });
    provider.expireCheckout.mockResolvedValue({ expired: false });
    provider.getCheckout.mockResolvedValue(expiredLookup);
    db.answerRpc("apply_payment_result", applied({ outcome: "failed", newly_confirmed: false }));
    await flow.settleOpenPayment(BOOKING_ID, "replaced");
    expect(db.calls("apply_payment_result")[0]).toMatchObject({ p_failed_reason: "expired" });
  });

  it("applies a payment XPay already took instead of cancelling", async () => {
    db.queue("payments", {
      id: PAYMENT_ID,
      status: "PENDING",
      provider: "fake",
      provider_session_id: SESSION,
    });
    provider.expireCheckout.mockResolvedValue({ expired: false });
    provider.getCheckout.mockResolvedValue(paidLookup);
    db.answerRpc("apply_payment_result", applied());
    expect(await flow.settleOpenPayment(BOOKING_ID, "cancelled")).toBe("paid");
    expect(db.calls("apply_payment_result")[0]).toMatchObject({
      p_paid: true,
      p_amount_piasters: 600_000,
      p_payment_intent_id: "pi_fake_1",
    });
  });

  it("is unavailable when XPay cannot be asked, and changes nothing", async () => {
    db.queue("payments", {
      id: PAYMENT_ID,
      status: "PENDING",
      provider: "fake",
      provider_session_id: SESSION,
    });
    provider.expireCheckout.mockRejectedValue(new Error("unreachable"));
    expect(await flow.settleOpenPayment(BOOKING_ID, "replaced")).toBe("unavailable");
    expect(db.calls("apply_payment_result")).toHaveLength(0);
  });

  it("never confirms a paid lookup without an amount", async () => {
    db.queue("payments", {
      id: PAYMENT_ID,
      status: "PENDING",
      provider: "fake",
      provider_session_id: SESSION,
    });
    provider.getCheckout.mockResolvedValue({ ...paidLookup, captured: null });
    expect(await flow.settleOpenPayment(BOOKING_ID, "replaced")).toBe("unavailable");
    expect(db.calls("apply_payment_result")).toHaveLength(0);
  });
});

describe("lookupAndApply (AC-27)", () => {
  it("asks the provider only when the throttle allows", async () => {
    db.answerRpc("checkout_claim_lookup", { data: false, error: null });
    expect(await flow.lookupAndApply(PAYMENT_ID)).toBe("skipped");
    expect(db.calls("checkout_claim_lookup")).toEqual([
      { p_payment_id: PAYMENT_ID, p_min_interval_seconds: 5 },
    ]);
    expect(provider.getCheckout).not.toHaveBeenCalled();
  });

  it("applies a paid lookup through the webhook's path", async () => {
    db.answerRpc("checkout_claim_lookup", { data: true, error: null });
    db.queue("payments", {
      id: PAYMENT_ID,
      booking_id: BOOKING_ID,
      status: "PENDING",
      provider: "fake",
      provider_session_id: SESSION,
    });
    provider.getCheckout.mockResolvedValue(paidLookup);
    db.answerRpc("apply_payment_result", applied());
    expect(await flow.lookupAndApply(PAYMENT_ID)).toBe("confirmed");
    expect(sendBookingEmails).toHaveBeenCalled();
  });

  it("leaves an open session alone", async () => {
    db.answerRpc("checkout_claim_lookup", { data: true, error: null });
    db.queue("payments", {
      id: PAYMENT_ID,
      booking_id: BOOKING_ID,
      status: "PENDING",
      provider: "fake",
      provider_session_id: SESSION,
    });
    provider.getCheckout.mockResolvedValue({ ...expiredLookup, status: "open" });
    expect(await flow.lookupAndApply(PAYMENT_ID)).toBe("noop");
    expect(db.calls("apply_payment_result")).toHaveLength(0);
  });
});

describe("applyRefundResult after a payout (spec 0009 AC-7)", () => {
  const result = (outcome: string) => ({
    data: [{ outcome, booking_id: BOOKING_ID, refund_id: REFUND_ID }],
    error: null,
  });
  const input = {
    provider: "fake" as const,
    providerRefundId: "re_dash_1",
    paymentIntentId: "pi_1",
    succeeded: false,
    event: null,
  };

  it("alerts the team once when the adopted refund lands on a settled payout", async () => {
    db.reset();
    raiseAlert.mockClear();
    sendOpsAlert.mockClear();
    db.answerRpc("apply_refund_result", result("recorded"));
    db.queue("settlements", {
      status: "SETTLED",
      booking_refunded_at: "2026-11-21T10:00:00Z",
      booking: { reference: "BK-7H3K9Q" },
    });
    await flow.applyRefundResult(input);
    expect(raiseAlert).toHaveBeenCalledWith("Booking refunded after payout", {
      reference: "BK-7H3K9Q",
    });
    expect(sendOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "refunded_after_payout", reference: "BK-7H3K9Q" }),
      `${BOOKING_ID}:refunded_after_payout`,
    );
  });

  it("stays quiet for a held settlement or a no-op result", async () => {
    db.reset();
    raiseAlert.mockClear();
    db.answerRpc("apply_refund_result", result("recorded"));
    db.queue("settlements", {
      status: "HELD",
      booking_refunded_at: "2026-11-21T10:00:00Z",
      booking: { reference: "BK-7H3K9Q" },
    });
    await flow.applyRefundResult(input);
    db.answerRpc("apply_refund_result", result("noop"));
    await flow.applyRefundResult(input);
    expect(raiseAlert).not.toHaveBeenCalledWith("Booking refunded after payout", expect.anything());
  });
});
