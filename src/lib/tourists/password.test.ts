import { describe, expect, it } from "vitest";
import { hasPasswordMark, hasRecentCodeSignIn, isAcceptablePassword } from "./password";

// Spec 0029 AC-B3 to AC-B5: the pure password rules.

describe("isAcceptablePassword (AC-B4)", () => {
  it("takes 12 characters or more, in any script, up to bcrypt's 72 bytes", () => {
    expect(isAcceptablePassword("elevenchars")).toBe(false);
    expect(isAcceptablePassword("twelve chars")).toBe(true);
    expect(isAcceptablePassword("قهوة بعد الفجر")).toBe(true);
    expect(isAcceptablePassword("x".repeat(72))).toBe(true);
    expect(isAcceptablePassword("x".repeat(73))).toBe(false);
    // 40 Arabic letters are 80 bytes: refused here, not cut short by the hash.
    expect(isAcceptablePassword("ك".repeat(40))).toBe(false);
  });

  it("refuses spaces only and the account's own email", () => {
    expect(isAcceptablePassword(" ".repeat(20))).toBe(false);
    expect(isAcceptablePassword("Tourist@Example.com", "tourist@example.com")).toBe(false);
    expect(isAcceptablePassword("tourist@example.com 7", "tourist@example.com")).toBe(true);
  });
});

describe("hasRecentCodeSignIn (AC-B3)", () => {
  const now = 1_800_000_000_000;
  const at = (method: string, minutesAgo: number) => ({
    amr: [{ method, timestamp: now / 1000 - minutesAgo * 60 }],
  });

  it("needs an emailed code within the minutes given", () => {
    expect(hasRecentCodeSignIn(at("otp", 0), 15, now)).toBe(true);
    expect(hasRecentCodeSignIn(at("otp", 15), 15, now)).toBe(true);
    expect(hasRecentCodeSignIn(at("otp", 16), 15, now)).toBe(false);
    expect(hasRecentCodeSignIn(at("password", 0), 15, now)).toBe(false);
    expect(hasRecentCodeSignIn(at("otp", -10), 15, now)).toBe(false);
  });

  it("refuses claims it cannot read", () => {
    for (const claims of [null, undefined, {}, { amr: "otp" }, { amr: ["otp"] }, { amr: [null] }]) {
      expect(hasRecentCodeSignIn(claims, 15, now)).toBe(false);
    }
    expect(hasRecentCodeSignIn({ amr: [{ method: "otp" }] }, 15, now)).toBe(false);
  });
});

describe("hasPasswordMark (AC-B5)", () => {
  it("counts only our server's own mark", () => {
    expect(hasPasswordMark({ password_set: true })).toBe(true);
    for (const meta of [null, {}, { password_set: "true" }, { password_set: null }, "x"]) {
      expect(hasPasswordMark(meta)).toBe(false);
    }
  });
});
