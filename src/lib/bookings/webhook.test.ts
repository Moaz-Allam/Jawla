import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0004 AC-22 and the webhook rows of the API surface, through the real door and the real fake
// provider (its secret is public, so tests sign events exactly as the fake does).

vi.mock("@/lib/observability/alerts", () => ({ raiseAlert: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const handlePaymentEvent = vi.fn();
vi.mock("./payment-flow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./payment-flow")>()),
  handlePaymentEvent,
}));

const { handleWebhookRequest } = await import("./webhook");
const { PaymentNotFoundError } = await import("./payment-flow");

const SECRET = "fake-provider-test-secret";
const PAYMENT_ID = "a0000000-0000-4000-8000-000000000001";

function body(type = "checkout.session.completed", livemode = false) {
  return JSON.stringify({
    id: "evt_test_1",
    object: "event",
    type,
    created: new Date().toISOString(),
    livemode,
    data: {
      object: {
        id: "cs_fake_1",
        object: "checkout.session",
        status: "complete",
        paymentStatus: "paid",
        currency: "EGP",
        amountTotal: 600_000,
        metadata: { payment_id: PAYMENT_ID },
        paymentIntentId: "pi_fake_1",
        paymentIntent: { id: "pi_fake_1", amountReceived: 600_000, currency: "EGP" },
      },
    },
  });
}

function request(raw: string, options: { secret?: string; at?: number; header?: string } = {}) {
  const t = Math.floor(options.at ?? Date.now() / 1000);
  const digest = createHmac("sha256", options.secret ?? SECRET)
    .update(`${t}.${raw}`)
    .digest("hex");
  return new Request("http://127.0.0.1:3100/api/webhooks/fake", {
    method: "POST",
    headers: { [options.header ?? "x-fake-signature"]: `t=${t},v1=${digest}` },
    body: raw,
  });
}

const deferred: (() => Promise<void>)[] = [];
const defer = (work: () => Promise<void>) => deferred.push(work);

beforeEach(() => {
  vi.clearAllMocks();
  deferred.length = 0;
  vi.stubEnv("PAYMENT_PROVIDER", "");
  vi.stubEnv("VERCEL_ENV", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("payment webhooks", () => {
  it("applies a correctly signed event and defers the outside work (200)", async () => {
    const work = vi.fn(async () => {});
    handlePaymentEvent.mockResolvedValue(work);
    const response = await handleWebhookRequest(request(body()), "fake", defer);

    expect(response.status).toBe(200);
    expect(handlePaymentEvent).toHaveBeenCalledWith(
      "fake",
      expect.objectContaining({
        kind: "checkout_paid",
        eventId: "evt_test_1",
        sessionId: "cs_fake_1",
        paymentIdFromMetadata: PAYMENT_ID,
        captured: { amountPiasters: 600_000, currency: "EGP" },
      }),
    );
    expect(deferred).toEqual([work]);
  });

  it("refuses a bad signature, a stale timestamp, and the wrong mode with 400, changing nothing", async () => {
    for (const r of [
      request(body(), { secret: "forged" }),
      request(body(), { at: Date.now() / 1000 - 301 }),
      request(body("checkout.session.completed", true)),
      new Request("http://x/api/webhooks/fake", { method: "POST", body: body() }),
    ]) {
      expect((await handleWebhookRequest(r, "fake", defer)).status).toBe(400);
    }
    expect(handlePaymentEvent).not.toHaveBeenCalled();
  });

  it("answers 500 for a verified body it cannot read, so the provider delivers it again", async () => {
    const unreadable = JSON.stringify({
      id: "evt_x",
      type: "checkout.session.completed",
      livemode: false,
      data: { object: {} },
    });
    expect((await handleWebhookRequest(request(unreadable), "fake", defer)).status).toBe(500);
    expect(handlePaymentEvent).not.toHaveBeenCalled();
  });

  it("answers 500 when no payment matches or the database fails", async () => {
    handlePaymentEvent.mockRejectedValueOnce(new PaymentNotFoundError());
    expect((await handleWebhookRequest(request(body()), "fake", defer)).status).toBe(500);
    handlePaymentEvent.mockRejectedValueOnce(new Error("apply_payment_result failed (08006)."));
    expect((await handleWebhookRequest(request(body()), "fake", defer)).status).toBe(500);
    expect(deferred).toHaveLength(0);
  });

  it("answers 200 for an event it ignores", async () => {
    handlePaymentEvent.mockResolvedValue(null);
    expect(
      (await handleWebhookRequest(request(body("customer.created")), "fake", defer)).status,
    ).toBe(200);
  });

  it("exists only for the active provider, and the fake never on a deployment (AC-35)", async () => {
    expect((await handleWebhookRequest(request(body()), "xpay", defer)).status).toBe(404);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await handleWebhookRequest(request(body()), "fake", defer)).status).toBe(404);
    expect(handlePaymentEvent).not.toHaveBeenCalled();
  });
});
