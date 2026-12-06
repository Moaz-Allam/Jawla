import { describe, expect, it } from "vitest";
import { hasPasswordSignIn, isTouristClaims } from "./claims";

describe("isTouristClaims (spec 0012 AC-10)", () => {
  it("is true only for the tourist mark in app_metadata", () => {
    expect(isTouristClaims({ app_metadata: { account: "tourist" } })).toBe(true);
    expect(isTouristClaims({ app_metadata: { account: "staff" } })).toBe(false);
    expect(isTouristClaims({ app_metadata: {} })).toBe(false);
    expect(isTouristClaims({ app_metadata: "tourist" })).toBe(false);
    expect(isTouristClaims({ app_metadata: null })).toBe(false);
    expect(isTouristClaims({})).toBe(false);
    expect(isTouristClaims(null)).toBe(false);
    expect(isTouristClaims(undefined)).toBe(false);
  });

  it("never reads the user editable user_metadata", () => {
    const claims = { app_metadata: {}, user_metadata: { account: "tourist" } };
    expect(isTouristClaims(claims)).toBe(false);
  });
});

describe("hasPasswordSignIn (spec 0012 AC-17)", () => {
  it("is true when amr lists a password sign in", () => {
    expect(hasPasswordSignIn({ amr: [{ method: "password", timestamp: 1 }] })).toBe(true);
    expect(
      hasPasswordSignIn({
        amr: [
          { method: "totp", timestamp: 2 },
          { method: "password", timestamp: 1 },
        ],
      }),
    ).toBe(true);
  });

  it("is false for a code or link session, or without amr", () => {
    expect(hasPasswordSignIn({ amr: [{ method: "otp", timestamp: 1 }] })).toBe(false);
    expect(hasPasswordSignIn({ amr: [] })).toBe(false);
    expect(hasPasswordSignIn({ amr: "password" })).toBe(false);
    expect(hasPasswordSignIn({ amr: ["password"] })).toBe(false);
    expect(hasPasswordSignIn({ amr: [null] })).toBe(false);
    expect(hasPasswordSignIn({})).toBe(false);
    expect(hasPasswordSignIn(null)).toBe(false);
  });
});
