import { describe, expect, it } from "vitest";
import {
  appHmacSecret,
  checkoutCookieName,
  checkoutToken,
  linkToken,
  paymentCancelToken,
  tokenMatches,
  viewCookieName,
} from "./tokens";

// Spec 0004 access tokens (Q2 rule): two different HMACs per booking, never stored, compared in
// constant time; the secret is required on deployments.

const SECRET = "s".repeat(40);
const booking = { id: "b0000000-0000-4000-8000-000000000001", tokenVersion: 1 };

describe("appHmacSecret", () => {
  it("reads APP_HMAC_SECRET", () => {
    expect(appHmacSecret({ APP_HMAC_SECRET: SECRET })).toBe(SECRET);
  });

  it("throws on a deployment without it (fail closed)", () => {
    expect(() => appHmacSecret({ VERCEL_ENV: "production" })).toThrow(/APP_HMAC_SECRET/);
    expect(() => appHmacSecret({ VERCEL_ENV: "preview" })).toThrow(/APP_HMAC_SECRET/);
  });

  it("falls back to a local secret only off deployments", () => {
    expect(appHmacSecret({}).length).toBeGreaterThanOrEqual(32);
    expect(appHmacSecret({ VERCEL_ENV: "development" })).toBe(appHmacSecret({}));
  });

  it("refuses a secret shorter than 32 characters", () => {
    expect(() => appHmacSecret({ APP_HMAC_SECRET: "short" })).toThrow(/32/);
  });
});

describe("checkout and link tokens", () => {
  it("are 256 bit base64url values, stable for the same booking", () => {
    const token = checkoutToken(booking, SECRET);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(checkoutToken(booking, SECRET)).toBe(token);
  });

  it("differ from each other, so a shared link can never act as the checkout cookie", () => {
    expect(linkToken(booking, SECRET)).not.toBe(checkoutToken(booking, SECRET));
  });

  it("change with the booking, the token version, and the secret", () => {
    const base = checkoutToken(booking, SECRET);
    expect(
      checkoutToken({ ...booking, id: "b0000000-0000-4000-8000-000000000002" }, SECRET),
    ).not.toBe(base);
    expect(checkoutToken({ ...booking, tokenVersion: 2 }, SECRET)).not.toBe(base);
    expect(checkoutToken(booking, "t".repeat(40))).not.toBe(base);
  });
});

describe("tokenMatches", () => {
  const expected = checkoutToken(booking, SECRET);

  it("accepts only the exact token", () => {
    expect(tokenMatches(expected, expected)).toBe(true);
    expect(tokenMatches(expected, `${expected.slice(0, -1)}A`)).toBe(expected.endsWith("A"));
    expect(tokenMatches(expected, linkToken(booking, SECRET))).toBe(false);
  });

  it("is false for a missing or wrong length value", () => {
    expect(tokenMatches(expected, undefined)).toBe(false);
    expect(tokenMatches(expected, null)).toBe(false);
    expect(tokenMatches(expected, "")).toBe(false);
    expect(tokenMatches(expected, `${expected}x`)).toBe(false);
  });
});

describe("checkoutCookieName", () => {
  it("is one cookie per reference", () => {
    expect(checkoutCookieName("BK-7KQ2MX")).toBe("leal_ck_BK-7KQ2MX");
  });

  it("carries the __Host- prefix on deployments, for both booking cookies (G1 review)", () => {
    const deployed = { VERCEL_ENV: "production" };
    expect(checkoutCookieName("BK-7KQ2MX", deployed)).toBe("__Host-leal_ck_BK-7KQ2MX");
    expect(viewCookieName("BK-7KQ2MX", deployed)).toBe("__Host-leal_bv_BK-7KQ2MX");
    expect(viewCookieName("BK-7KQ2MX", {})).toBe("leal_bv_BK-7KQ2MX");
  });
});

describe("paymentCancelToken (G1 review 2026-10-11)", () => {
  const secret = "s".repeat(40);
  const paymentId = "a0000000-0000-4000-8000-000000000001";

  it("is a stable 256 bit value per payment, different from the booking tokens", () => {
    const token = paymentCancelToken(paymentId, secret);
    expect(token).toBe(paymentCancelToken(paymentId, secret));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toBe(paymentCancelToken("a0000000-0000-4000-8000-000000000002", secret));
    expect(token).not.toBe(checkoutToken({ id: paymentId, tokenVersion: 1 }, secret));
    expect(token).not.toBe(linkToken({ id: paymentId, tokenVersion: 1 }, secret));
  });
});
