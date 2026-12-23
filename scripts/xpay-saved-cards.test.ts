import { describe, expect, it, vi } from "vitest";
// @ts-expect-error plain Node script without type declarations
import { paymentBody, remove, resume, start, testKey } from "./xpay-saved-cards.mjs";

// Spec 0029 AC-A8: the test mode check of what saved cards assume. It refuses a live key before any
// request, and its output never holds the key.

const KEY = "sk_test_SECRETVALUE123";
const env = { XPAY_SECRET_KEY: KEY };
type Answer = [number, unknown];
function xpay(answers: Record<string, Answer>) {
  return vi.fn(async (url: string, init: { method: string }) => {
    const path = url.replace("https://api.xpay.app", "");
    const match = Object.entries(answers).find(([key]) => `${init.method} ${path}`.startsWith(key));
    const [status, body] = match?.[1] ?? [404, { error: { code: "not_found" } }];
    return new Response(JSON.stringify(body), { status });
  });
}

describe("xpay:saved-cards", () => {
  it("refuses a live or missing key before asking XPay anything", async () => {
    const fetchImpl = xpay({});
    await expect(start({ XPAY_SECRET_KEY: "sk_live_x" }, fetchImpl)).rejects.toThrow(/LIVE key/);
    await expect(remove({}, "pm_1", fetchImpl)).rejects.toThrow(/sk_test_/);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(testKey(env)).toBe(KEY);
  });

  it("reports what XPay refuses by its code", async () => {
    const { lines, state } = await start(
      env,
      xpay({
        "POST /checkout/sessions": [
          400,
          { error: { code: "parameter_unknown", param: "paymentIntentData.setupFutureUsage" } },
        ],
      }),
    );
    expect(lines[0]).toMatch(/^FAIL .*400 parameter_unknown \(paymentIntentData/);
    expect(state.session).toBeNull();
    expect(lines.join("\n")).not.toContain(KEY);
  });

  it("reads the paid card back, offers a second page, and asks XPay to forget the card", async () => {
    const page = "https://checkout.xpay.app/cs_2";
    const fetchImpl = xpay({
      "GET /checkout/sessions/cs_1": [
        200,
        {
          paymentStatus: "paid",
          paymentIntent: {
            paymentMethod: {
              id: "pm_1",
              card: { brand: "mastercard", last4: "0008", expMonth: 1, expYear: 2039 },
            },
          },
        },
      ],
      "GET /customers/external/": [200, { id: "cus_1" }],
      "POST /checkout/sessions": [201, { id: "cs_2", url: page }],
      "POST /payment-methods/pm_1/detach": [200, {}],
    });
    const { lines, methodId } = await resume(env, { ref: "r", session: "cs_1" }, fetchImpl);
    expect(lines.map((l: string) => l.slice(0, 4))).toEqual(["PASS", "PASS", "PASS", "LOOK"]);
    expect(lines.at(-1)).toContain(page);
    expect(await remove(env, methodId, fetchImpl)).toMatch(/^PASS/);
  });

  it("asks for the card to be kept the way the app does", () => {
    expect(paymentBody("r", { save: true })).toMatchObject({
      externalCustomerId: "r",
      paymentIntentData: { setupFutureUsage: "on_session" },
    });
    expect(paymentBody("r", { save: false })).not.toHaveProperty("paymentIntentData");
  });
});
