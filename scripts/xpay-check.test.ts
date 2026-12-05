import { describe, expect, it, vi } from "vitest";
import {
  checkAccount,
  checkSettings,
  checkWebhooks,
  REQUIRED_EVENTS,
  runChecks,
  // @ts-expect-error plain Node script without type declarations
} from "./xpay-check.mjs";

// Spec 0015 AC-6: the owner's XPay account check. Each check passes or fails with a reason, and no
// output ever contains the key or the webhook secret.

const KEY = "sk_test_SECRETVALUE123";
const WHSEC = "whsec_SECRETVALUE456";
const env = { PAYMENT_PROVIDER: "xpay", XPAY_SECRET_KEY: KEY, XPAY_WEBHOOK_SECRET: WHSEC };
const account = {
  displayName: "Leal",
  apiKey: { type: "SECRET", mode: "test" },
  supportedCurrencies: [{ code: "EGP", paymentMethodTypes: ["card", "valu", "fawry"] }],
};
const endpoint = {
  url: "https://leal.world/api/webhooks/xpay",
  status: "enabled",
  livemode: false,
  enabledEvents: REQUIRED_EVENTS,
};

function fakeFetch(accountBody: unknown, hooksBody: unknown, accountStatus = 200) {
  return vi.fn(async (url: string) => {
    const isAccount = url.endsWith("/account");
    return new Response(JSON.stringify(isAccount ? accountBody : hooksBody), {
      status: isAccount ? accountStatus : 200,
    });
  });
}

describe("xpay:check", () => {
  it("passes a correct test setup, never printing a secret", async () => {
    const fetchImpl = fakeFetch(account, { data: [endpoint] });
    const results = await runChecks(env, "https://leal.world", fetchImpl);
    expect(results.every((r: { ok: boolean }) => r.ok)).toBe(true);
    expect(JSON.stringify(results)).not.toMatch(/SECRETVALUE/);
    expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual([
      "https://api.xpay.app/account",
      "https://api.xpay.app/webhook-endpoints",
    ]);
  });

  it("fails bad settings without echoing them, and refuses a live key before G3", () => {
    const bad = checkSettings({ XPAY_SECRET_KEY: "pk_test_SECRETVALUE", XPAY_WEBHOOK_SECRET: "x" });
    expect(bad.results.filter((r: { ok: boolean }) => !r.ok)).toHaveLength(3);
    expect(JSON.stringify(bad.results)).not.toMatch(/SECRETVALUE/);
    const liveAtG3 = checkSettings({ ...env, XPAY_SECRET_KEY: "sk_live_x" }, true);
    expect(liveAtG3.results.filter((r: { ok: boolean }) => !r.ok)).toHaveLength(0);
    const testAtG3 = checkSettings(env, true);
    expect(testAtG3.results).toContainEqual(
      expect.objectContaining({ ok: false, name: "Live key for gate G3" }),
    );
    const live = checkSettings({ ...env, XPAY_SECRET_KEY: "sk_live_x" });
    expect(live.results).toContainEqual(
      expect.objectContaining({ ok: false, name: "Test mode before gate G3" }),
    );
    const masked = checkSettings({ ...env, XPAY_SECRET_KEY: "sk_test_ab•••• 12" });
    expect(masked.results.at(-1)).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/space.*masked/),
    });
    expect(JSON.stringify(masked.results)).not.toMatch(/ab|12/);
  });

  it("with --live, requires the account to be approved for live payments (G3)", () => {
    const liveAccount = { ...account, apiKey: { type: "SECRET", mode: "live" } };
    const notYet = checkAccount(200, { ...liveAccount, livePaymentsEnabled: false }, "live", true);
    expect(notYet).toContainEqual(
      expect.objectContaining({ ok: false, name: "Account approved for live payments" }),
    );
    const approved = checkAccount(200, { ...liveAccount, livePaymentsEnabled: true }, "live", true);
    expect(approved.every((r: { ok: boolean }) => r.ok)).toBe(true);
  });

  it("names a missing payment method and a refused key", () => {
    const noValu = checkAccount(
      200,
      { ...account, supportedCurrencies: [{ code: "EGP", paymentMethodTypes: ["card"] }] },
      "test",
    );
    expect(noValu.at(-1)).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/missing valu/),
    });
    expect(checkAccount(401, { error: { code: "invalid_api_key" } }, "test")[0]).toMatchObject({
      ok: false,
      detail: "GET /account answered 401 (invalid_api_key)",
    });
  });

  it("finds a missing, disabled, wrong mode, duplicated, or under subscribed endpoint", () => {
    const origin = "https://leal.world";
    expect(checkWebhooks(200, { data: [] }, "test", origin)[0].ok).toBe(false);
    expect(
      checkWebhooks(200, { data: [{ ...endpoint, livemode: true }] }, "test", origin)[0].ok,
    ).toBe(false);
    expect(
      checkWebhooks(200, { data: [{ ...endpoint, status: "disabled" }] }, "test", origin)[0].ok,
    ).toBe(false);
    expect(
      checkWebhooks(200, { data: [endpoint, endpoint] }, "test", origin).some(
        (r: { ok: boolean }) => !r.ok,
      ),
    ).toBe(true);
    const few = checkWebhooks(
      200,
      { data: [{ ...endpoint, enabledEvents: ["checkout.session.completed"] }] },
      "test",
      origin,
    );
    expect(few.at(-1)).toMatchObject({ ok: false, detail: expect.stringMatching(/refund.failed/) });
    const all = checkWebhooks(
      200,
      { data: [{ ...endpoint, enabledEvents: ["*"] }] },
      "test",
      origin,
    );
    expect(all.every((r: { ok: boolean }) => r.ok)).toBe(true);
  });
});
