import { describe, expect, it } from "vitest";
import {
  appHmacSecret,
  checkoutCookieName,
  checkoutToken,
  linkToken,
  tokenMatches,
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
    expect(checkoutCookieName("BK-7KQ2MX")).toBe("jawla_ck_BK-7KQ2MX");
  });
});
