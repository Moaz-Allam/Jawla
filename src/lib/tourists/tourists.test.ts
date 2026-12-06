import { describe, expect, it } from "vitest";
import { countBucket, myBookingLabel } from "./labels";
import { normalizeSignInCode, normalizeTouristEmail, signInLinkToken } from "./sign-in";

describe("normalizeTouristEmail (spec 0012 AC-3)", () => {
  it("trims and lowercases a valid address", () => {
    expect(normalizeTouristEmail("  Tourist.One@Example.COM ")).toBe("tourist.one@example.com");
  });

  it("refuses anything that is not one valid address of at most 254 characters", () => {
    for (const value of [
      "",
      "   ",
      "no-at-sign",
      "two@@example.com",
      "a@b@example.com",
      "a@",
      "@example.com",
      "a b@example.com",
      `${"a".repeat(250)}@x.co`,
      42,
      null,
      undefined,
      ["a@example.com"],
    ]) {
      expect(normalizeTouristEmail(value)).toBeNull();
    }
  });
});

describe("normalizeSignInCode (spec 0012 AC-2)", () => {
  it("accepts 8 plain digits, with spaces, hyphens, and direction marks removed", () => {
    expect(normalizeSignInCode("04817263")).toBe("04817263");
    expect(normalizeSignInCode(" 0481 7263 ")).toBe("04817263");
    expect(normalizeSignInCode("0481-7263")).toBe("04817263");
    expect(normalizeSignInCode("0481 7263")).toBe("04817263");
    expect(normalizeSignInCode("‎04817263‏")).toBe("04817263");
  });

  it("turns Arabic Indic and Eastern Arabic Indic digits into plain digits", () => {
    expect(normalizeSignInCode("٠٤٨١٧٢٦٣")).toBe("04817263");
    expect(normalizeSignInCode("۰۴۸۱۷۲۶۳")).toBe("04817263");
    expect(normalizeSignInCode("٠٤٨١ 7263")).toBe("04817263");
  });

  it("refuses anything but exactly 8 digits", () => {
    for (const value of ["0481726", "048172631", "0481726a", "", "abcdefgh", 4817263, null]) {
      expect(normalizeSignInCode(value)).toBeNull();
    }
  });
});

describe("signInLinkToken (spec 0012 AC-6)", () => {
  it("accepts Supabase's hashed token shape only", () => {
    const hashed = "a".repeat(56);
    expect(signInLinkToken(hashed)).toBe(hashed);
    expect(signInLinkToken("short")).toBeNull();
    expect(signInLinkToken(`${hashed}"><script>`)).toBeNull();
    expect(signInLinkToken("a".repeat(257))).toBeNull();
    expect(signInLinkToken(["a".repeat(56)])).toBeNull();
    expect(signInLinkToken(null)).toBeNull();
  });
});

describe("myBookingLabel (spec 0012 AC-7)", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  const ahead = "2026-12-10T05:00:00Z";
  const past = "2026-12-01T05:00:00Z";
  const row = (status: string, departsAt: string, latestRefundStatus: string | null = null) => ({
    status,
    departsAt,
    latestRefundStatus,
  });

  it("labels confirmed bookings by their departure", () => {
    expect(myBookingLabel(row("CONFIRMED", ahead), now)).toBe("confirmed");
    expect(myBookingLabel(row("CONFIRMED", past), now)).toBe("completed");
    expect(myBookingLabel(row("COMPLETED", past), now)).toBe("completed");
  });

  it("labels every cancelled state as cancelled without a refund", () => {
    for (const status of ["CUSTOMER_CANCELLED", "AGENCY_CANCELLED", "ADMIN_CANCELLED"]) {
      expect(myBookingLabel(row(status, ahead), now)).toBe("cancelled");
    }
  });

  it("lets the latest refund label the row", () => {
    expect(myBookingLabel(row("CUSTOMER_CANCELLED", ahead, "REFUND_PENDING"), now)).toBe(
      "refund_pending",
    );
    expect(myBookingLabel(row("AGENCY_CANCELLED", past, "REFUNDED"), now)).toBe("refunded");
    expect(myBookingLabel(row("CONFIRMED", ahead, "REFUNDED"), now)).toBe("refunded");
  });
});

describe("countBucket (spec 0012 AC-15)", () => {
  it("buckets the count", () => {
    expect([0, 1, 2, 5, 6, 100].map(countBucket)).toEqual(["0", "1", "2-5", "2-5", "6+", "6+"]);
  });
});
