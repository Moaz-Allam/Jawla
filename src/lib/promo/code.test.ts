import { describe, expect, it } from "vitest";
import { generateCode, isCodeFormat, normalizeCode } from "./code";

describe("promo code text (spec 0032)", () => {
  it("trims and uses capitals", () => {
    expect(normalizeCode("  launch15 ")).toBe("LAUNCH15");
    expect(normalizeCode("   ")).toBeNull();
    expect(normalizeCode(undefined)).toBeNull();
  });

  it("accepts 4 to 20 letters, digits, and inner hyphens", () => {
    expect(isCodeFormat("LEAL")).toBe(true);
    expect(isCodeFormat("NEW-YEAR-2027")).toBe(true);
    expect(isCodeFormat("ABC")).toBe(false);
    expect(isCodeFormat("A".repeat(21))).toBe(false);
    expect(isCodeFormat("-LEAL")).toBe(false);
    expect(isCodeFormat("LEAL-")).toBe(false);
    expect(isCodeFormat("LE AL")).toBe(false);
    expect(isCodeFormat("leal")).toBe(false);
  });

  it("generates codes in the format without look-alike characters", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateCode();
      expect(code).toHaveLength(8);
      expect(isCodeFormat(code)).toBe(true);
      expect(code).not.toMatch(/[01OIL]/);
    }
  });
});
