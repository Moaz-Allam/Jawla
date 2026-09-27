import { describe, expect, it } from "vitest";
import { createFakeProvider, signFakeCallback } from "./fake";
import { resolvePaymentProviderName } from "./index";

describe("resolvePaymentProviderName", () => {
  it("defaults to the fake provider outside production", () => {
    expect(resolvePaymentProviderName({})).toBe("fake");
    expect(resolvePaymentProviderName({ VERCEL_ENV: "preview" })).toBe("fake");
  });

  it("refuses the fake provider in production", () => {
    expect(() => resolvePaymentProviderName({ VERCEL_ENV: "production" })).toThrow(/not allowed/);
  });
});

describe("fake provider callbacks", () => {
  const body = JSON.stringify({
    providerPaymentId: "fake_1",
    bookingReference: "BK-00231",
    status: "PAID",
    amountPiasters: 600000,
  });

  it("accepts a correctly signed callback", async () => {
    const provider = createFakeProvider();
    const result = await provider.verifyCallback({
      headers: { "x-fake-signature": signFakeCallback(body) },
      query: {},
      body,
    });
    expect(result).toEqual({
      providerPaymentId: "fake_1",
      bookingReference: "BK-00231",
      status: "PAID",
      amount: { amountPiasters: 600000, currency: "EGP" },
    });
  });

  it("rejects a missing or forged signature", async () => {
    const provider = createFakeProvider();
    expect(await provider.verifyCallback({ headers: {}, query: {}, body })).toBeNull();
    expect(
      await provider.verifyCallback({
        headers: { "x-fake-signature": signFakeCallback(body.replace("PAID", "FAILED")) },
        query: {},
        body,
      }),
    ).toBeNull();
  });
});
