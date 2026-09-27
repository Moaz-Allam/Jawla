import { describe, expect, it } from "vitest";
import { createFakeProvider, signFakeCallback } from "./fake";
import { resolvePaymentProviderName } from "./index";

describe("resolvePaymentProviderName", () => {
  it("defaults to the fake provider locally and in CI", () => {
    expect(resolvePaymentProviderName({})).toBe("fake");
    expect(resolvePaymentProviderName({ VERCEL_ENV: "development" })).toBe("fake");
  });

  it("refuses the fake provider on any deployment", () => {
    expect(() => resolvePaymentProviderName({ VERCEL_ENV: "production" })).toThrow(/not allowed/);
    expect(() => resolvePaymentProviderName({ VERCEL_ENV: "preview" })).toThrow(/not allowed/);
  });
});

describe("fake provider callbacks", () => {
  const body = JSON.stringify({
    providerPaymentId: "fake_1",
    bookingReference: "BK-00231",
    status: "PAID",
    amountPiasters: 600000,
  });

  const verify = (b: unknown, signature?: string) =>
    createFakeProvider().verifyCallback({
      headers: signature ? { "x-fake-signature": signature } : {},
      query: {},
      body: b,
    });

  it("accepts a correctly signed callback", async () => {
    expect(await verify(body, signFakeCallback(body))).toEqual({
      providerPaymentId: "fake_1",
      bookingReference: "BK-00231",
      status: "PAID",
      amount: { amountPiasters: 600000, currency: "EGP" },
    });
  });

  it("rejects a missing, forged, or wrong-length signature", async () => {
    expect(await verify(body)).toBeNull();
    expect(await verify(body, signFakeCallback(body.replace("PAID", "FAILED")))).toBeNull();
    expect(await verify(body, "abc")).toBeNull();
  });

  it("rejects a non-string body", async () => {
    expect(await verify(JSON.parse(body), signFakeCallback(body))).toBeNull();
  });

  it("rejects a signed body with an unknown status, a fractional amount, or invalid JSON", async () => {
    for (const bad of [
      body.replace('"PAID"', '"REFUNDED"'),
      body.replace("600000", "6000.5"),
      "not json",
    ]) {
      expect(await verify(bad, signFakeCallback(bad))).toBeNull();
    }
  });
});
