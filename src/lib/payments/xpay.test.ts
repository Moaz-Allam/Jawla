import { describe, expect, it, vi } from "vitest";
import { PaymentProviderError } from "./errors";
import { signatureHeader } from "./signature";
import type { CreateCheckoutInput } from "./types";
import { createXpayProvider, readXpayConfig, type XpayConfig } from "./xpay";

vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

// XPay shaped payloads follow docs.xpay.app (API reference objects, event reference), read
// 2026-10-10 and 2026-10-11. The owner's test account (S1) confirms them before slice 05 goes live.

const PAYMENT_ID = "6f2c1f7e-2b8a-4c39-9a51-0d4b9b3c2e11";
const BOOKING_ID = "0a4f8a52-6f1d-4b1e-8d1b-5c3b7b0f9e21";
const NOW = 1_760_000_000;

const config: XpayConfig = {
  secretKey: "sk_test_abc",
  webhookSecret: "whsec_test_secret",
  apiBase: "https://api.xpay.test",
  livemode: false,
};

type Call = { url: string; init: RequestInit };

function fakeFetch(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const answer = answers.shift();
    if (!answer) throw new Error("No more answers");
    if (answer instanceof Error) throw answer;
    return answer;
  }) as typeof fetch;
  return { fn, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const timeout = () =>
  Object.assign(new Error("The operation timed out."), { name: "TimeoutError" });

function provider(fetchFn: typeof fetch) {
  return createXpayProvider(config, {
    fetch: fetchFn,
    nowSeconds: () => NOW,
    sleep: async () => {},
  });
}

const checkoutInput: CreateCheckoutInput = {
  bookingReference: "BK-7KQ2MX",
  bookingId: BOOKING_ID,
  paymentId: PAYMENT_ID,
  lineItems: [
    { name: "Sunrise Balloon, 16 Oct 2026 (adult)", unitAmountPiasters: 300_000, quantity: 2 },
    { name: "Sunrise Balloon, 16 Oct 2026 (child)", unitAmountPiasters: 150_000, quantity: 1 },
  ],
  amount: { amountPiasters: 750_000, currency: "EGP" },
  customerEmail: "tourist@example.com",
  locale: "ar",
  returnUrl: "https://leal.world/ar/checkout/BK-7KQ2MX/return?session_id={CHECKOUT_SESSION_ID}",
  cancelUrl: "https://leal.world/ar/checkout/BK-7KQ2MX?payment=cancelled",
  idempotencyKey: PAYMENT_ID,
};

function paidSession(overrides: Record<string, unknown> = {}) {
  return {
    id: "cs_test_1",
    object: "checkout.session",
    status: "complete",
    paymentStatus: "paid",
    currency: "EGP",
    amountTotal: 750_000,
    livemode: false,
    metadata: { payment_id: PAYMENT_ID, booking_id: BOOKING_ID, booking_reference: "BK-7KQ2MX" },
    paymentIntentId: "pi_test_1",
    paymentIntent: {
      id: "pi_test_1",
      object: "payment_intent",
      amount: 750_000,
      amountReceived: 750_000,
      currency: "EGP",
      status: "SUCCEEDED",
      latestCharge: { id: "ch_test_1", object: "charge" },
    },
    ...overrides,
  };
}

function event(type: string, object: unknown, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    id: "evt_test_1",
    object: "event",
    type,
    created: "2026-10-11T10:00:00.000Z",
    livemode: false,
    data: { object },
    ...overrides,
  });
}

function signed(rawBody: string, at = NOW, secret = config.webhookSecret) {
  const header = signatureHeader(secret, rawBody, at);
  return { headers: new Headers({ "xpay-signature": header }), rawBody };
}

describe("readXpayConfig", () => {
  const base = { XPAY_SECRET_KEY: "sk_test_x", XPAY_WEBHOOK_SECRET: "whsec_y" };

  it("reads the mode from the key prefix and defaults the API base", () => {
    expect(readXpayConfig(base)).toEqual({
      secretKey: "sk_test_x",
      webhookSecret: "whsec_y",
      apiBase: "https://api.xpay.app",
      livemode: false,
    });
    expect(readXpayConfig({ ...base, XPAY_SECRET_KEY: "sk_live_x" }).livemode).toBe(true);
  });

  it("fails closed when a setting is missing or malformed (AC-35)", () => {
    expect(() => readXpayConfig({})).toThrow(/XPAY_SECRET_KEY/);
    expect(() => readXpayConfig({ ...base, XPAY_SECRET_KEY: "pk_test_x" })).toThrow(
      /XPAY_SECRET_KEY/,
    );
    expect(() => readXpayConfig({ XPAY_SECRET_KEY: "sk_test_x" })).toThrow(/XPAY_WEBHOOK_SECRET/);
    expect(() => readXpayConfig({ ...base, XPAY_API_BASE: "http://api.xpay.app" })).toThrow(
      /https/,
    );
  });
});

describe("saved cards (spec 0029 part A)", () => {
  const session = () => json({ id: "cs_test_1", url: "https://checkout.xpay.app/cs_test_1" }, 201);
  const withCard = { ...checkoutInput, customer: { ref: "ref-1", saveCard: true } };
  const keyOf = (call: Call) => (call.init.headers as Record<string, string>)["Idempotency-Key"];
  const bodyOf = (call: Call) => JSON.parse(String(call.init.body)) as Record<string, unknown>;

  it("names the customer, and asks to keep the card only when they ticked it", async () => {
    const asked = fakeFetch(session());
    await expect(provider(asked.fn).createCheckout(withCard)).resolves.toMatchObject({
      customerAttached: true,
    });
    expect(bodyOf(asked.calls[0]!)).toMatchObject({
      externalCustomerId: "ref-1",
      paymentIntentData: { setupFutureUsage: "on_session" },
    });

    const returning = fakeFetch(session());
    await provider(returning.fn).createCheckout({
      ...checkoutInput,
      customer: { ref: "ref-1", saveCard: false },
    });
    expect(bodyOf(returning.calls[0]!)).toMatchObject({ externalCustomerId: "ref-1" });
    expect(bodyOf(returning.calls[0]!)).not.toHaveProperty("paymentIntentData");
  });

  it("falls back to a plain payment, under its own key, when XPay refuses the request", async () => {
    for (const status of [400, 422]) {
      const { fn, calls } = fakeFetch(
        json({ error: { code: "parameter_unknown" } }, status),
        session(),
      );
      await expect(provider(fn).createCheckout(withCard)).resolves.toMatchObject({
        sessionId: "cs_test_1",
        customerAttached: false,
      });
      expect(calls.map(keyOf)).toEqual([PAYMENT_ID, `${PAYMENT_ID}:plain`]);
      expect(bodyOf(calls[1]!)).not.toHaveProperty("externalCustomerId");
      expect(bodyOf(calls[1]!)).not.toHaveProperty("paymentIntentData");
      expect(bodyOf(calls[1]!)).toMatchObject({ metadata: { payment_id: PAYMENT_ID } });
    }
  });

  it("never asks for a second session when the first may exist (no double charge)", async () => {
    // Timeouts, 5xx, and "still in flight" retry the SAME key and body, then give up.
    for (const answers of [
      [timeout(), timeout()],
      [json({}, 503), json({}, 503)],
      [json({}, 409), json({}, 409)],
    ]) {
      const { fn, calls } = fakeFetch(...answers);
      await expect(provider(fn).createCheckout(withCard)).rejects.toThrow();
      expect(calls.map(keyOf)).toEqual([PAYMENT_ID, PAYMENT_ID]);
      expect(String(calls[1]!.init.body)).toBe(String(calls[0]!.init.body));
    }
    // A refusal that is not about the request (the key, the limits) is not retried at all.
    for (const status of [401, 403, 429]) {
      const { fn, calls } = fakeFetch(json({}, status));
      await expect(provider(fn).createCheckout(withCard)).rejects.toThrow();
      expect(calls).toHaveLength(1);
    }
  });

  it("reads the card a paid session was paid with, and never fails on one it cannot read", async () => {
    const paidWith = (paymentMethod: unknown, overrides = {}) =>
      paidSession({
        paymentIntent: { ...paidSession().paymentIntent, paymentMethod },
        ...overrides,
      });
    const card = { brand: "VISA", last4: "0008", expMonth: "1", expYear: 39 };
    const read = async (value: unknown) =>
      (await provider(fakeFetch(json(value)).fn).getCheckout("cs_test_1")).card;

    expect(await read(paidWith({ id: "pm_1", type: "CARD", card }))).toEqual({
      methodId: "pm_1",
      brand: "visa",
      last4: "0008",
      expMonth: 1,
      expYear: 2039,
    });
    expect(await read(paidWith({ id: "pm_1", type: "valu" }))).toBeNull();
    const tooLong = { ...card, last4: "51234500" };
    expect(await read(paidWith({ id: "pm_1", type: "card", card: tooLong }))).toBeNull();
    expect(await read(paidWith("pm_1"))).toBeNull();
    const open = { paymentStatus: "unpaid", status: "open" };
    expect(await read(paidWith({ id: "pm_1", type: "card", card }, open))).toBeNull();
  });

  it("says a card is removed only when XPay does", async () => {
    const ok = fakeFetch(json({ id: "pm_1" }));
    await provider(ok.fn).removeCard({ customerRef: "ref-1", methodId: "pm_1" });
    expect(ok.calls[0]!.url).toBe("https://api.xpay.test/payment-methods/pm_1/detach");
    await expect(
      provider(fakeFetch(json({}, 404)).fn).removeCard({ customerRef: "ref-1", methodId: "pm_1" }),
    ).rejects.toThrow(/refused/);
  });
});

describe("createCheckout", () => {
  it("creates a hosted session for exactly the total, cards and ValU only, keyed by the payment id", async () => {
    const { fn, calls } = fakeFetch(
      json({ id: "cs_test_1", url: "https://checkout.xpay.app/cs_test_1" }, 201),
    );
    const session = await provider(fn).createCheckout(checkoutInput);

    expect(session).toEqual({
      sessionId: "cs_test_1",
      url: "https://checkout.xpay.app/cs_test_1",
      customerAttached: false,
    });
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url).toBe("https://api.xpay.test/checkout/sessions");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk_test_abc");
    expect(headers["Idempotency-Key"]).toBe(PAYMENT_ID);
    expect(JSON.parse(String(init.body))).toEqual({
      mode: "payment",
      uiMode: "hosted",
      currency: "EGP",
      lineItems: [
        {
          priceData: {
            currency: "EGP",
            unitAmount: 300_000,
            productData: { name: "Sunrise Balloon, 16 Oct 2026 (adult)" },
          },
          quantity: 2,
        },
        {
          priceData: {
            currency: "EGP",
            unitAmount: 150_000,
            productData: { name: "Sunrise Balloon, 16 Oct 2026 (child)" },
          },
          quantity: 1,
        },
      ],
      afterCompletion: { type: "redirect", redirect: { url: checkoutInput.returnUrl } },
      cancelUrl: checkoutInput.cancelUrl,
      customerDetails: { email: "tourist@example.com" },
      locale: "ar",
      paymentMethodTypes: ["card", "valu"],
      expiresAfterMinutes: 30,
      metadata: { booking_reference: "BK-7KQ2MX", booking_id: BOOKING_ID, payment_id: PAYMENT_ID },
    });
  });

  it("refuses line items that do not add up to the total (rule 2)", async () => {
    const { fn, calls } = fakeFetch();
    await expect(
      provider(fn).createCheckout({
        ...checkoutInput,
        amount: { amountPiasters: 750_100, currency: "EGP" },
      }),
    ).rejects.toThrow(/add up/);
    expect(calls).toHaveLength(0);
  });

  it("retries a timed out create once with the same key", async () => {
    const { fn, calls } = fakeFetch(
      timeout(),
      json({ id: "cs_test_1", url: "https://checkout.xpay.app/cs_test_1" }),
    );
    await expect(provider(fn).createCheckout(checkoutInput)).resolves.toMatchObject({
      sessionId: "cs_test_1",
    });
    expect(calls).toHaveLength(2);
    const keys = calls.map((c) => (c.init.headers as Record<string, string>)["Idempotency-Key"]);
    expect(keys).toEqual([PAYMENT_ID, PAYMENT_ID]);
  });

  it("gives up after the one retry, and never retries a refusal", async () => {
    const twice = fakeFetch(timeout(), timeout());
    await expect(provider(twice.fn).createCheckout(checkoutInput)).rejects.toThrow(/timed out/);
    expect(twice.calls).toHaveLength(2);

    const refused = fakeFetch(
      json(
        {
          error: { type: "invalid_request_error", code: "parameter_invalid", message: "x" },
          request_id: "req_1",
        },
        400,
      ),
    );
    const error = await provider(refused.fn)
      .createCheckout(checkoutInput)
      .catch((e) => e);
    expect(error).toBeInstanceOf(PaymentProviderError);
    expect(error).toMatchObject({ status: 400, code: "parameter_invalid", requestId: "req_1" });
    expect(refused.calls).toHaveLength(1);
  });

  it("waits XPay's Retry-After on a 409 in flight, capped at 3 seconds (spec 0015 AC-4)", async () => {
    const waits: number[] = [];
    const ok = () => json({ id: "cs_test_1", url: "https://checkout.xpay.app/cs_test_1" });
    const inFlight = (retryAfter?: string) =>
      new Response(JSON.stringify({ error: { code: "idempotency_key_in_use" } }), {
        status: 409,
        headers: retryAfter === undefined ? {} : { "retry-after": retryAfter },
      });
    for (const header of ["1", "10", "soon", undefined]) {
      const { fn, calls } = fakeFetch(inFlight(header), ok());
      const xpay = createXpayProvider(config, {
        fetch: fn,
        nowSeconds: () => NOW,
        sleep: async (ms) => void waits.push(ms),
      });
      await expect(xpay.createCheckout(checkoutInput)).resolves.toMatchObject({
        sessionId: "cs_test_1",
      });
      expect(calls).toHaveLength(2);
    }
    expect(waits).toEqual([1000, 3000, 3000, 3000]);
  });

  it("retries a 5xx once and refuses an answer without an https URL", async () => {
    const { fn } = fakeFetch(
      json({}, 502),
      json({ id: "cs_test_1", url: "http://checkout.xpay.app/x" }),
    );
    await expect(provider(fn).createCheckout(checkoutInput)).rejects.toThrow(/could not be read/);
  });

  it("never puts the key or the email in an error message", async () => {
    const { fn } = fakeFetch(json({ error: { code: "x" } }, 400));
    const error: Error = await provider(fn)
      .createCheckout(checkoutInput)
      .catch((e) => e);
    expect(error.message).not.toContain("sk_test_abc");
    expect(error.message).not.toContain("tourist@example.com");
  });
});

describe("expireCheckout", () => {
  it("expires an open session", async () => {
    const { fn, calls } = fakeFetch(
      json({ ...paidSession(), status: "expired", paymentStatus: "unpaid" }),
    );
    await expect(provider(fn).expireCheckout("cs_test_1")).resolves.toEqual({ expired: true });
    expect(calls[0]!.url).toBe("https://api.xpay.test/checkout/sessions/cs_test_1/expire");
  });

  it("reports a session that is no longer open, and throws on anything else", async () => {
    await expect(
      provider(fakeFetch(json({ error: {} }, 409)).fn).expireCheckout("cs_test_1"),
    ).resolves.toEqual({
      expired: false,
    });
    await expect(
      provider(fakeFetch(json({ error: {} }, 404)).fn).expireCheckout("cs_x"),
    ).rejects.toThrow(PaymentProviderError);
  });
});

describe("getCheckout", () => {
  it("reads the captured amount from the payment intent", async () => {
    const { fn, calls } = fakeFetch(json(paidSession()));
    await expect(provider(fn).getCheckout("cs_test_1")).resolves.toEqual({
      sessionId: "cs_test_1",
      status: "complete",
      paid: true,
      captured: { amountPiasters: 750_000, currency: "EGP" },
      paymentIntentId: "pi_test_1",
      chargeId: "ch_test_1",
      paymentIdFromMetadata: PAYMENT_ID,
      card: null,
    });
    expect(calls[0]!.init.method).toBe("GET");
  });

  it("falls back to the session total when the intent shows nothing received", async () => {
    const session = paidSession({
      amountTotal: 740_000,
      paymentIntent: { id: "pi_test_1", amountReceived: 0, latestCharge: "ch_test_1" },
    });
    const lookup = await provider(fakeFetch(json(session)).fn).getCheckout("cs_test_1");
    expect(lookup.captured).toEqual({ amountPiasters: 740_000, currency: "EGP" });
    expect(lookup.chargeId).toBe("ch_test_1");
  });

  it("never shows an amount it cannot see, nor for an unpaid session (AC-22)", async () => {
    const blind = paidSession({ amountTotal: null, paymentIntent: null });
    expect(
      (await provider(fakeFetch(json(blind)).fn).getCheckout("cs_test_1")).captured,
    ).toBeNull();
    const open = paidSession({
      status: "open",
      paymentStatus: "unpaid",
      paymentIntent: null,
      paymentIntentId: null,
    });
    const lookup = await provider(fakeFetch(json(open)).fn).getCheckout("cs_test_1");
    expect(lookup).toMatchObject({
      status: "open",
      paid: false,
      captured: null,
      paymentIntentId: null,
    });
  });

  it("refuses an answer for another session or with unknown states", async () => {
    await expect(
      provider(fakeFetch(json(paidSession({ id: "cs_other" }))).fn).getCheckout("cs_test_1"),
    ).rejects.toThrow(/could not be read/);
    await expect(
      provider(fakeFetch(json(paidSession({ status: "done" }))).fn).getCheckout("cs_test_1"),
    ).rejects.toThrow(/could not be read/);
  });

  it("ignores metadata that is not our payment id", async () => {
    const lookup = await provider(
      fakeFetch(json(paidSession({ metadata: { payment_id: "x" } }))).fn,
    ).getCheckout("cs_test_1");
    expect(lookup.paymentIdFromMetadata).toBeNull();
  });
});

describe("refunds", () => {
  it("requests a refund of the captured amount keyed by our refund id", async () => {
    const { fn, calls } = fakeFetch(
      json(
        {
          id: "re_1",
          object: "refund",
          amount: 750_000,
          currency: "EGP",
          status: "PENDING",
          paymentIntentId: "pi_test_1",
          chargeId: "ch_test_1",
        },
        201,
      ),
    );
    const refund = await provider(fn).refund({
      paymentIntentId: "pi_test_1",
      amountPiasters: 750_000,
      idempotencyKey: "4c1d3b9e-0f2a-4b7c-9e8d-1a2b3c4d5e6f",
    });
    expect(refund).toEqual({
      refundId: "re_1",
      status: "pending",
      paymentIntentId: "pi_test_1",
      amount: { amountPiasters: 750_000, currency: "EGP" },
    });
    expect(calls[0]!.url).toBe("https://api.xpay.test/refunds");
    expect((calls[0]!.init.headers as Record<string, string>)["Idempotency-Key"]).toBe(
      "4c1d3b9e-0f2a-4b7c-9e8d-1a2b3c4d5e6f",
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      paymentIntentId: "pi_test_1",
      amount: 750_000,
    });
  });

  it("maps XPay's refund states", async () => {
    for (const [status, state] of [
      ["SUCCEEDED", "succeeded"],
      ["REQUIRES_ACTION", "pending"],
      ["FAILED", "failed"],
      ["CANCELED", "failed"],
      ["succeeded", "succeeded"],
    ] as const) {
      const { fn } = fakeFetch(json({ id: "re_1", status, paymentIntentId: "pi_test_1" }));
      expect((await provider(fn).getRefund("re_1")).status).toBe(state);
    }
  });

  it("lists refunds through the session's charge, bare array or wrapped", async () => {
    const refund = {
      id: "re_1",
      status: "SUCCEEDED",
      paymentIntentId: "pi_test_1",
      amount: 750_000,
      currency: "EGP",
    };
    for (const list of [[refund], { data: [refund] }]) {
      const { fn, calls } = fakeFetch(json(paidSession()), json(list));
      const refunds = await provider(fn).listRefunds("cs_test_1");
      expect(refunds.map((r) => r.refundId)).toEqual(["re_1"]);
      expect(calls[1]!.url).toBe("https://api.xpay.test/refunds?chargeId=ch_test_1&limit=100");
    }
  });

  it("lists nothing when the session has no charge", async () => {
    const { fn, calls } = fakeFetch(
      json(paidSession({ paymentIntent: null, paymentStatus: "unpaid", status: "expired" })),
    );
    await expect(provider(fn).listRefunds("cs_test_1")).resolves.toEqual([]);
    expect(calls).toHaveLength(1);
  });
});

describe("verifyCallback (AC-22)", () => {
  const completed = event("checkout.session.completed", paidSession());

  it("accepts a signed event and reads the paid session", async () => {
    await expect(provider(fakeFetch().fn).verifyCallback(signed(completed))).resolves.toEqual({
      eventId: "evt_test_1",
      eventType: "checkout.session.completed",
      livemode: false,
      kind: "checkout_paid",
      sessionId: "cs_test_1",
      paymentIdFromMetadata: PAYMENT_ID,
      captured: { amountPiasters: 750_000, currency: "EGP" },
      paymentIntentId: "pi_test_1",
    });
  });

  it("refuses a bad, missing, or malformed signature", async () => {
    const p = provider(fakeFetch().fn);
    await expect(p.verifyCallback(signed(completed, NOW, "whsec_other"))).resolves.toBeNull();
    await expect(
      p.verifyCallback({ headers: new Headers(), rawBody: completed }),
    ).resolves.toBeNull();
    await expect(
      p.verifyCallback({
        headers: new Headers({ "xpay-signature": "v1=abc" }),
        rawBody: completed,
      }),
    ).resolves.toBeNull();
    const tampered = signed(completed);
    await expect(
      p.verifyCallback({ headers: tampered.headers, rawBody: completed.replace("750000", "1") }),
    ).resolves.toBeNull();
  });

  it("refuses a timestamp more than 5 minutes away", async () => {
    const p = provider(fakeFetch().fn);
    await expect(p.verifyCallback(signed(completed, NOW - 301))).resolves.toBeNull();
    await expect(p.verifyCallback(signed(completed, NOW + 301))).resolves.toBeNull();
    await expect(p.verifyCallback(signed(completed, NOW - 300))).resolves.not.toBeNull();
  });

  it("refuses an event from the other mode", async () => {
    const live = event("checkout.session.completed", paidSession(), { livemode: true });
    await expect(provider(fakeFetch().fn).verifyCallback(signed(live))).resolves.toBeNull();
  });

  it("accepts any matching v1 when XPay rotates secrets", async () => {
    const header = `${signatureHeader(config.webhookSecret, completed, NOW)},v1=deadbeef`;
    const rotated = { headers: new Headers({ "xpay-signature": header }), rawBody: completed };
    await expect(provider(fakeFetch().fn).verifyCallback(rotated)).resolves.not.toBeNull();
  });

  it("throws when a verified body cannot be read (the route answers 500)", async () => {
    const p = provider(fakeFetch().fn);
    await expect(p.verifyCallback(signed("not json"))).rejects.toThrow();
    await expect(
      p.verifyCallback(signed(event("checkout.session.completed", { id: "cs_test_1" }))),
    ).rejects.toThrow(/Unreadable/);
  });

  it.each([
    ["checkout.session.async_payment_succeeded", paidSession(), "checkout_paid"],
    [
      "checkout.session.completed",
      paidSession({ paymentStatus: "unpaid", paymentIntent: null }),
      "ignored",
    ],
    [
      "checkout.session.async_payment_failed",
      paidSession({ paymentStatus: "unpaid", paymentIntent: null }),
      "checkout_failed",
    ],
    [
      "checkout.session.expired",
      paidSession({ status: "expired", paymentStatus: "unpaid", paymentIntent: null }),
      "checkout_failed",
    ],
    ["payment_intent.created", { id: "pi_test_1" }, "ignored"],
  ])("maps %s", async (type, object, kind) => {
    const result = await provider(fakeFetch().fn).verifyCallback(signed(event(type, object)));
    expect(result?.kind).toBe(kind);
  });

  it("names the failure reason", async () => {
    const unpaid = paidSession({ status: "expired", paymentStatus: "unpaid", paymentIntent: null });
    const expired = await provider(fakeFetch().fn).verifyCallback(
      signed(event("checkout.session.expired", unpaid)),
    );
    expect(expired).toMatchObject({
      kind: "checkout_failed",
      reason: "expired",
      paymentIdFromMetadata: PAYMENT_ID,
    });
    const failed = await provider(fakeFetch().fn).verifyCallback(
      signed(event("checkout.session.async_payment_failed", unpaid)),
    );
    expect(failed).toMatchObject({ kind: "checkout_failed", reason: "provider_failed" });
  });

  it("treats a paid session as paid whatever the event name", async () => {
    const result = await provider(fakeFetch().fn).verifyCallback(
      signed(event("checkout.session.expired", paidSession())),
    );
    expect(result?.kind).toBe("checkout_paid");
  });

  it("reads a full refund from charge.refunded, and leaves partial refunds alone", async () => {
    const charge = {
      id: "ch_test_1",
      object: "charge",
      paymentIntentId: "pi_test_1",
      amountCaptured: 750_000,
      amountRefunded: 750_000,
      refunded: true,
      refunds: { data: [{ id: "re_1", status: "SUCCEEDED", paymentIntentId: "pi_test_1" }] },
    };
    const full = await provider(fakeFetch().fn).verifyCallback(
      signed(event("charge.refunded", charge)),
    );
    expect(full).toMatchObject({
      kind: "refund_succeeded",
      refundId: "re_1",
      paymentIntentId: "pi_test_1",
    });

    const partial = { ...charge, amountRefunded: 100_000, refunded: false };
    const ignored = await provider(fakeFetch().fn).verifyCallback(
      signed(event("charge.refunded", partial)),
    );
    expect(ignored?.kind).toBe("ignored");
  });

  it("reads refund.created and refund.failed", async () => {
    const refund = {
      id: "re_1",
      object: "refund",
      status: "PENDING",
      paymentIntentId: "pi_test_1",
    };
    const created = await provider(fakeFetch().fn).verifyCallback(
      signed(event("refund.created", refund)),
    );
    expect(created).toMatchObject({
      kind: "refund_created",
      refundId: "re_1",
      paymentIntentId: "pi_test_1",
    });
    const failed = await provider(fakeFetch().fn).verifyCallback(
      signed(event("refund.failed", { ...refund, status: "FAILED" })),
    );
    expect(failed).toMatchObject({ kind: "refund_failed", refundId: "re_1" });
  });
});

describe("case differences in XPay's answers (review 2026-10-11)", () => {
  it("reads upper case states and lower case currencies the same way", async () => {
    const session = paidSession({
      status: "COMPLETE",
      paymentStatus: "PAID",
      currency: "egp",
      paymentIntent: {
        id: "pi_test_1",
        amountReceived: 750_000,
        currency: "egp",
        latestCharge: { id: "ch_test_1" },
      },
    });
    const lookup = await provider(fakeFetch(json(session)).fn).getCheckout("cs_test_1");
    expect(lookup).toMatchObject({
      status: "complete",
      paid: true,
      captured: { amountPiasters: 750_000, currency: "EGP" },
    });
  });

  it("still refuses states it does not know", async () => {
    const session = paidSession({ status: "Finished" });
    await expect(provider(fakeFetch(json(session)).fn).getCheckout("cs_test_1")).rejects.toThrow(
      /could not be read/,
    );
  });
});

describe("refund amounts in events (G1 review 2026-10-11)", () => {
  const verify = (type: string, object: unknown) =>
    provider(fakeFetch().fn).verifyCallback(signed(event(type, object)));

  it("ignores a charge.refunded that does not say it was refunded in full", async () => {
    const unknown = { id: "ch_test_1", paymentIntentId: "pi_test_1", refunds: { data: [] } };
    expect((await verify("charge.refunded", unknown))?.kind).toBe("ignored");
  });

  it("carries the refunded amount so a partial refund is never taken for ours", async () => {
    const full = {
      id: "ch_test_1",
      paymentIntentId: "pi_test_1",
      amountCaptured: 750_000,
      amountRefunded: 750_000,
      currency: "EGP",
      refunded: true,
    };
    expect(await verify("charge.refunded", full)).toMatchObject({
      kind: "refund_succeeded",
      amount: { amountPiasters: 750_000, currency: "EGP" },
    });
    const created = {
      id: "re_2",
      status: "PENDING",
      paymentIntentId: "pi_test_1",
      amount: 100_000,
      currency: "EGP",
    };
    expect(await verify("refund.created", created)).toMatchObject({
      kind: "refund_created",
      amount: { amountPiasters: 100_000, currency: "EGP" },
    });
  });
});

describe("payment page host (G1 review 2026-10-11)", () => {
  it("sends the tourist only to XPay's own pages over https", async () => {
    for (const url of [
      "https://evil.example/pay",
      "https://xpay.app.evil.example/x",
      "http://checkout.xpay.app/x",
    ]) {
      const { fn } = fakeFetch(json({ id: "cs_test_1", url }, 201));
      await expect(provider(fn).createCheckout(checkoutInput)).rejects.toThrow(/could not be read/);
    }
    const { fn } = fakeFetch(
      json({ id: "cs_test_1", url: "https://checkout.xpay.app/cs_test_1" }, 201),
    );
    await expect(provider(fn).createCheckout(checkoutInput)).resolves.toMatchObject({
      sessionId: "cs_test_1",
    });
  });
});
