import { describe, expect, it } from "vitest";
import { createFakeProvider, createFakeStore, FAKE_SIGNATURE_HEADER, signFakeEvent } from "./fake";
import { resolvePaymentProviderName, savedCardsEnabled } from "./index";
import type { CreateCheckoutInput, PaymentEvent } from "./types";

describe("resolvePaymentProviderName", () => {
  it("defaults to the fake provider locally and in CI", () => {
    expect(resolvePaymentProviderName({})).toBe("fake");
    expect(resolvePaymentProviderName({ VERCEL_ENV: "development" })).toBe("fake");
    expect(resolvePaymentProviderName({ PAYMENT_PROVIDER: "" })).toBe("fake");
  });

  it("refuses the fake provider on any deployment (AC-35)", () => {
    expect(() => resolvePaymentProviderName({ VERCEL_ENV: "production" })).toThrow(/not allowed/);
    expect(() => resolvePaymentProviderName({ VERCEL_ENV: "preview" })).toThrow(/not allowed/);
    expect(() =>
      resolvePaymentProviderName({ VERCEL_ENV: "preview", PAYMENT_PROVIDER: "fake" }),
    ).toThrow(/not allowed/);
  });

  it("makes a production build name its provider (no silent fake default)", () => {
    expect(() => resolvePaymentProviderName({ NODE_ENV: "production" })).toThrow(
      /PAYMENT_PROVIDER/,
    );
    // A local production build (end to end tests) says so; elsewhere the fake is refused.
    expect(
      resolvePaymentProviderName({
        NODE_ENV: "production",
        PAYMENT_PROVIDER: "fake",
        LEAL_LOCAL_RUN: "1",
      }),
    ).toBe("fake");
    expect(() =>
      resolvePaymentProviderName({ NODE_ENV: "production", PAYMENT_PROVIDER: "fake" }),
    ).toThrow(/not allowed/);
  });

  it("accepts xpay anywhere and refuses unknown names", () => {
    expect(resolvePaymentProviderName({ VERCEL_ENV: "production", PAYMENT_PROVIDER: "xpay" })).toBe(
      "xpay",
    );
    expect(resolvePaymentProviderName({ PAYMENT_PROVIDER: "xpay" })).toBe("xpay");
    expect(() => resolvePaymentProviderName({ PAYMENT_PROVIDER: "paymob" })).toThrow(/Unknown/);
  });
});

const PAYMENT_ID = "6f2c1f7e-2b8a-4c39-9a51-0d4b9b3c2e11";
const input: CreateCheckoutInput = {
  bookingReference: "BK-7KQ2MX",
  bookingId: "0a4f8a52-6f1d-4b1e-8d1b-5c3b7b0f9e21",
  paymentId: PAYMENT_ID,
  lineItems: [{ name: "Trip, 16 Oct 2026 (adult)", unitAmountPiasters: 300_000, quantity: 2 }],
  amount: { amountPiasters: 600_000, currency: "EGP" },
  customerEmail: "tourist@example.com",
  locale: "en",
  returnUrl: "http://127.0.0.1:3100/checkout/BK-7KQ2MX/return?session_id={CHECKOUT_SESSION_ID}",
  cancelUrl: "http://127.0.0.1:3100/checkout/BK-7KQ2MX?payment=cancelled",
  idempotencyKey: PAYMENT_ID,
};

function setup(nowMs = () => 1_760_000_000_000) {
  const delivered: { rawBody: string; signature: string }[] = [];
  const fake = createFakeProvider({
    origin: () => "http://127.0.0.1:3100",
    store: createFakeStore(),
    nowMs,
    deliver: async (rawBody, signature) => {
      delivered.push({ rawBody, signature });
    },
  });
  // The route's own check: what the fake delivers must verify through the same provider.
  const verify = (d: { rawBody: string; signature: string }) =>
    fake.verifyCallback({
      headers: new Headers({ [FAKE_SIGNATURE_HEADER]: d.signature }),
      rawBody: d.rawBody,
    });
  return { fake, delivered, verify };
}

describe("savedCardsEnabled (spec 0029 AC-A1)", () => {
  it("is off by default, and a live key needs its own word", () => {
    expect(savedCardsEnabled({})).toBe(false);
    expect(savedCardsEnabled({ SAVED_CARDS: "" })).toBe(false);
    expect(savedCardsEnabled({ SAVED_CARDS: "true" })).toBe(false);
    expect(savedCardsEnabled({ SAVED_CARDS: "on", PAYMENT_PROVIDER: "fake" })).toBe(true);
    const xpay = (key: string, setting: string) =>
      savedCardsEnabled({ PAYMENT_PROVIDER: "xpay", XPAY_SECRET_KEY: key, SAVED_CARDS: setting });
    expect(xpay("sk_test_x", "on")).toBe(true);
    expect(xpay("sk_live_x", "on")).toBe(false);
    expect(xpay("", "on")).toBe(false);
    expect(xpay("sk_live_x", "live")).toBe(true);
  });
});

describe("fake provider: saved cards (spec 0029)", () => {
  const pay = (n: number, saveCard?: boolean) => ({
    ...input,
    idempotencyKey: `key-${n}`,
    ...(saveCard === undefined ? {} : { customer: { ref: "ref-1", saveCard } }),
  });

  it("offers a kept card on the next payment, once, and stops after it is removed", async () => {
    const { fake, delivered } = setup();
    const first = await fake.createCheckout(pay(1, true));
    expect(fake.console.page(first.sessionId)).not.toContain("Pay with saved");
    await fake.console.act(first.sessionId, "pay");
    const { card } = await fake.getCheckout(first.sessionId);
    expect(card).toMatchObject({ brand: "visa", last4: "4242", expMonth: 12, expYear: 2030 });

    const second = await fake.createCheckout(pay(2, false));
    expect(fake.console.page(second.sessionId)).toContain("Pay with saved visa ending in 4242");
    await fake.console.act(second.sessionId, "pay_saved");
    // Pressing it again changes nothing: one payment, one event, the same payment intent.
    const paid = await fake.getCheckout(second.sessionId);
    await fake.console.act(second.sessionId, "pay_saved");
    expect(await fake.getCheckout(second.sessionId)).toEqual(paid);
    expect(paid.card).toEqual(card);
    expect(delivered).toHaveLength(2);

    await fake.removeCard({ customerRef: "ref-1", methodId: card!.methodId });
    const third = await fake.createCheckout(pay(3, false));
    expect(fake.console.page(third.sessionId)).not.toContain("Pay with saved");
    await expect(
      fake.removeCard({ customerRef: "ref-1", methodId: card!.methodId }),
    ).rejects.toThrow();
  });

  it("keeps nothing for a guest or an unticked box, and never offers another tourist's card", async () => {
    const { fake } = setup();
    for (const [n, saveCard] of [
      [1, undefined],
      [2, false],
    ] as const) {
      const { sessionId } = await fake.createCheckout(pay(n, saveCard));
      await fake.console.act(sessionId, "pay");
    }
    const kept = await fake.createCheckout(pay(3, true));
    expect(fake.console.page(kept.sessionId)).not.toContain("Pay with saved");
    await fake.console.act(kept.sessionId, "pay");
    const other = await fake.createCheckout({
      ...input,
      idempotencyKey: "key-4",
      customer: { ref: "ref-2", saveCard: false },
    });
    expect(fake.console.page(other.sessionId)).not.toContain("Pay with saved");
    const guest = await fake.createCheckout(pay(5));
    expect(fake.console.page(guest.sessionId)).not.toContain("Pay with saved");
  });
});

describe("fake provider", () => {
  it("creates one hosted session per idempotency key", async () => {
    const { fake } = setup();
    const first = await fake.createCheckout(input);
    const again = await fake.createCheckout(input);
    expect(again).toEqual(first);
    expect(first.url).toBe(`http://127.0.0.1:3100/api/payments/fake/${first.sessionId}`);
    await expect(fake.getCheckout(first.sessionId)).resolves.toMatchObject({
      status: "open",
      paid: false,
      captured: null,
      paymentIdFromMetadata: PAYMENT_ID,
    });
  });

  it("refuses line items that do not add up to the total", async () => {
    const { fake } = setup();
    await expect(
      fake.createCheckout({ ...input, amount: { amountPiasters: 1, currency: "EGP" } }),
    ).rejects.toThrow(/add up/);
  });

  it("pays, delivers a signed XPay shaped event, and returns to the return URL", async () => {
    const { fake, delivered, verify } = setup();
    const { sessionId } = await fake.createCheckout(input);
    const next = await fake.console.act(sessionId, "pay");

    expect(next).toBe(`http://127.0.0.1:3100/checkout/BK-7KQ2MX/return?session_id=${sessionId}`);
    expect(delivered).toHaveLength(1);
    const event = (await verify(delivered[0]!)) as Extract<PaymentEvent, { kind: "checkout_paid" }>;
    expect(event).toMatchObject({
      kind: "checkout_paid",
      eventType: "checkout.session.completed",
      sessionId,
      paymentIdFromMetadata: PAYMENT_ID,
      captured: { amountPiasters: 600_000, currency: "EGP" },
      livemode: false,
    });
    expect(event.paymentIntentId).toMatch(/^pi_fake_/);
    await expect(fake.getCheckout(sessionId)).resolves.toMatchObject({
      status: "complete",
      paid: true,
    });
  });

  it("pays without a webhook, so only a lookup can find it", async () => {
    const { fake, delivered } = setup();
    const { sessionId } = await fake.createCheckout(input);
    await fake.console.act(sessionId, "pay_silent");
    expect(delivered).toHaveLength(0);
    await expect(fake.getCheckout(sessionId)).resolves.toMatchObject({ paid: true });
  });

  it("fails into an expired session and the cancel URL; cancel alone changes nothing", async () => {
    const { fake, delivered, verify } = setup();
    const { sessionId } = await fake.createCheckout(input);
    expect(await fake.console.act(sessionId, "cancel")).toBe(input.cancelUrl);
    expect(delivered).toHaveLength(0);
    expect((await fake.getCheckout(sessionId)).status).toBe("open");

    expect(await fake.console.act(sessionId, "fail")).toBe(input.cancelUrl);
    expect(await verify(delivered[0]!)).toMatchObject({
      kind: "checkout_failed",
      reason: "expired",
    });
  });

  it("delivers the same event again on redeliver", async () => {
    const { fake, delivered } = setup();
    const { sessionId } = await fake.createCheckout(input);
    await fake.console.act(sessionId, "pay");
    await fake.console.act(sessionId, "redeliver");
    expect(delivered).toHaveLength(2);
    expect(JSON.parse(delivered[1]!.rawBody).id).toBe(JSON.parse(delivered[0]!.rawBody).id);
  });

  it("expires an open session once, and lets a session lapse after 30 minutes", async () => {
    let now = 1_760_000_000_000;
    const { fake } = setup(() => now);
    const a = await fake.createCheckout(input);
    await expect(fake.expireCheckout(a.sessionId)).resolves.toEqual({ expired: true });
    await expect(fake.expireCheckout(a.sessionId)).resolves.toEqual({ expired: false });

    const b = await fake.createCheckout({ ...input, idempotencyKey: "other" });
    now += 31 * 60_000;
    expect((await fake.getCheckout(b.sessionId)).status).toBe("expired");
  });

  it("refunds once per key, then confirms with charge.refunded", async () => {
    const { fake, delivered, verify } = setup();
    const { sessionId } = await fake.createCheckout(input);
    await fake.console.act(sessionId, "pay");
    const { paymentIntentId } = await fake.getCheckout(sessionId);

    const refund = await fake.refund({
      paymentIntentId: paymentIntentId!,
      amountPiasters: 600_000,
      idempotencyKey: "refund-1",
    });
    expect(refund.status).toBe("pending");
    const again = await fake.refund({
      paymentIntentId: paymentIntentId!,
      amountPiasters: 600_000,
      idempotencyKey: "refund-1",
    });
    expect(again.refundId).toBe(refund.refundId);

    await fake.console.flush();
    expect(await verify(delivered.at(-1)!)).toMatchObject({
      kind: "refund_succeeded",
      refundId: refund.refundId,
      paymentIntentId,
    });
    await expect(fake.getRefund(refund.refundId)).resolves.toMatchObject({ status: "succeeded" });
    await expect(fake.listRefunds(sessionId)).resolves.toHaveLength(1);
  });

  it("refuses refunds of unpaid sessions and of more than was captured", async () => {
    const { fake } = setup();
    const { sessionId } = await fake.createCheckout(input);
    await expect(
      fake.refund({ paymentIntentId: "pi_none", amountPiasters: 1, idempotencyKey: "k" }),
    ).rejects.toThrow(/404/);
    await fake.console.act(sessionId, "pay_silent");
    const { paymentIntentId } = await fake.getCheckout(sessionId);
    await expect(
      fake.refund({
        paymentIntentId: paymentIntentId!,
        amountPiasters: 600_001,
        idempotencyKey: "k2",
      }),
    ).rejects.toThrow(/400/);
  });

  it("refuses unsigned, forged, stale, and live events", async () => {
    const { fake, delivered } = setup();
    const { sessionId } = await fake.createCheckout(input);
    await fake.console.act(sessionId, "pay");
    const { rawBody } = delivered[0]!;
    const verifyWith = (signature: string | null, body = rawBody) =>
      fake.verifyCallback({
        headers: new Headers(signature ? { [FAKE_SIGNATURE_HEADER]: signature } : {}),
        rawBody: body,
      });

    await expect(verifyWith(null)).resolves.toBeNull();
    await expect(
      verifyWith(signFakeEvent(rawBody, 1_760_000_000), rawBody.replace("600000", "1")),
    ).resolves.toBeNull();
    await expect(verifyWith(signFakeEvent(rawBody, 1_760_000_000 - 301))).resolves.toBeNull();
    const live = rawBody.replace('"livemode":false', '"livemode":true');
    await expect(verifyWith(signFakeEvent(live, 1_760_000_000), live)).resolves.toBeNull();
  });

  it("renders its hosted page escaped, and nothing for an unknown session", async () => {
    const { fake } = setup();
    const { sessionId } = await fake.createCheckout(input);
    const html = fake.console.page(sessionId)!;
    expect(html).toContain("EGP 6,000");
    for (const action of ["pay", "pay_silent", "fail", "cancel", "redeliver"]) {
      expect(html).toContain(`value="${action}"`);
    }
    expect(html).not.toContain("tourist@example.com");
    expect(fake.console.page("cs_unknown")).toBeNull();
    expect(await fake.console.act("cs_unknown", "pay")).toBeNull();
  });
});
