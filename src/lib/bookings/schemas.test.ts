import { describe, expect, it } from "vitest";
import { platform } from "@/config/platform";
import { commonCountryOptions, countryOptions, isCountryCode } from "./countries";
import {
  cancellationRequestSchema,
  checkoutDetailsSchema,
  fieldErrors,
  startCheckoutSchema,
  touristDetailsSchema,
} from "./schemas";
import { displayStatus, isHoldActive } from "./status";

// Spec 0004 AC-13, AC-15, AC-16: tourist input rules (the database checks again) and the derived
// "Expired" label.

const departureId = "f0000000-0000-4000-8000-000000000011";
const reserve = { departureId, adults: 2, children: 1, turnstileToken: "tok", locale: "en" };

describe("startCheckoutSchema", () => {
  it("accepts 1 to 10 travelers with at least one adult", () => {
    expect(startCheckoutSchema.safeParse(reserve).success).toBe(true);
    expect(startCheckoutSchema.safeParse({ ...reserve, adults: 10, children: 0 }).success).toBe(
      true,
    );
  });

  it("refuses no adult, fractions, and more than 10 per type", () => {
    for (const change of [{ adults: 0 }, { adults: 1.5 }, { children: -1 }, { adults: 11 }]) {
      const result = startCheckoutSchema.safeParse({ ...reserve, ...change });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe("invalid_travelers");
    }
  });

  it("refuses a missing Turnstile token as a failed bot check", () => {
    const result = startCheckoutSchema.safeParse({ ...reserve, turnstileToken: "" });
    expect(result.error?.issues[0]?.message).toBe("bot_check_failed");
  });

  it("drops a malformed analytics id instead of refusing", () => {
    const result = startCheckoutSchema.parse({ ...reserve, analyticsId: "x".repeat(500) });
    expect(result.analyticsId).toBeUndefined();
    // PostHog anonymous ids are UUIDs; anything else is dropped (G1 review 2026-10-11).
    expect(
      startCheckoutSchema.parse({ ...reserve, analyticsId: " ph-1 " }).analyticsId,
    ).toBeUndefined();
    expect(
      startCheckoutSchema.parse({
        ...reserve,
        analyticsId: " 0192f7a0-1c2b-7d3e-8f40-5a6b7c8d9e0f ",
      }).analyticsId,
    ).toBe("0192f7a0-1c2b-7d3e-8f40-5a6b7c8d9e0f");
  });
});

const details = {
  reference: "BK-7KQ2MX",
  email: " Mona@Example.COM ",
  phone: "+20 100 123 4567",
  nationality: "eg",
  travelers: [
    { fullName: "  Mona Adel ", type: "adult" },
    { fullName: "يوسف", type: "child" },
  ],
};

describe("checkoutDetailsSchema", () => {
  it("normalizes the email, phone, nationality, and names", () => {
    const parsed = checkoutDetailsSchema.parse(details);
    expect(parsed.email).toBe("mona@example.com");
    expect(parsed.phone).toBe("+201001234567");
    expect(parsed.nationality).toBe("EG");
    expect(parsed.travelers.map((t) => t.fullName)).toEqual(["Mona Adel", "يوسف"]);
  });

  it.each([
    ["phone without the country code", { phone: "01001234567" }, "phone", "invalid_phone"],
    ["phone with a leading 0 country code", { phone: "+0201001234" }, "phone", "invalid_phone"],
    ["phone too short", { phone: "+2010012" }, "phone", "invalid_phone"],
    ["phone too long", { phone: "+2010012345678901" }, "phone", "invalid_phone"],
    ["email without @", { email: "mona.example.com" }, "email", "invalid_email"],
    ["unknown country", { nationality: "XX" }, "nationality", "invalid_nationality"],
  ])("refuses a %s", (_label, change, field, code) => {
    const result = checkoutDetailsSchema.safeParse({ ...details, ...change });
    expect(result.success).toBe(false);
    expect(fieldErrors(result.error!)[field]).toBe(code);
  });

  it("marks every bad traveler name by position", () => {
    const result = checkoutDetailsSchema.safeParse({
      ...details,
      travelers: [
        { fullName: "   ", type: "adult" },
        { fullName: "x".repeat(121), type: "child" },
      ],
    });
    expect(fieldErrors(result.error!)).toEqual({
      "travelers.0.fullName": "invalid_name",
      "travelers.1.fullName": "invalid_name",
    });
  });

  it("refuses control characters in a name", () => {
    const result = checkoutDetailsSchema.safeParse({
      ...details,
      travelers: [{ fullName: "Mona\u0000Adel", type: "adult" }],
    });
    expect(fieldErrors(result.error!)["travelers.0.fullName"]).toBe("invalid_name");
  });

  it("accepts 120 characters exactly", () => {
    const result = checkoutDetailsSchema.safeParse({
      ...details,
      travelers: [{ fullName: "x".repeat(120), type: "adult" }],
    });
    expect(result.success).toBe(true);
  });
});

describe("countries", () => {
  it("lists every code once, named and sorted in the page language", () => {
    const english = countryOptions("en");
    expect(new Set(english.map((c) => c.code)).size).toBe(english.length);
    expect(english.find((c) => c.code === "EG")?.name).toBe("Egypt");
    expect(countryOptions("ar").find((c) => c.code === "EG")?.name).toBe("مصر");
    const names = english.map((c) => c.name);
    expect(names).toEqual([...names].sort(new Intl.Collator("en").compare));
  });

  it("knows real codes only", () => {
    expect(isCountryCode("EG")).toBe(true);
    expect(isCountryCode("XX")).toBe(false);
    expect(isCountryCode("eg")).toBe(false);
  });

  it("picks the most chosen group in the configured order, named like the A to Z list (spec 0013 AC-18)", () => {
    const arabic = countryOptions("ar");
    const common = commonCountryOptions(arabic, platform.commonNationalities);
    expect(common.map((c) => c.code)).toEqual([...platform.commonNationalities]);
    expect(common[0]).toEqual(arabic.find((c) => c.code === "EG"));
    expect(platform.commonNationalities.every((code) => isCountryCode(code))).toBe(true);
    expect(commonCountryOptions(arabic, ["XX", "FR"]).map((c) => c.code)).toEqual(["FR"]);
  });
});

describe("displayStatus", () => {
  const now = new Date("2026-10-10T10:00:00Z");

  it("labels a hold or open payment past its time as Expired, never storing it", () => {
    expect(displayStatus("CHECKOUT_HOLD", "2026-10-10T09:59:59Z", now)).toBe("EXPIRED");
    expect(displayStatus("PAYMENT_PENDING", "2026-10-10T10:00:00Z", now)).toBe("EXPIRED");
    expect(displayStatus("CHECKOUT_HOLD", "2026-10-10T10:05:00Z", now)).toBe("CHECKOUT_HOLD");
  });

  it("never labels a confirmed booking Expired", () => {
    expect(displayStatus("CONFIRMED", "2026-10-01T00:00:00Z", now)).toBe("CONFIRMED");
    expect(isHoldActive("CONFIRMED", "2026-10-11T00:00:00Z", now)).toBe(false);
  });
});

describe("touristDetailsSchema (spec 0019 AC-11)", () => {
  it("keeps the checkout rules and normalizes the same way", () => {
    expect(
      touristDetailsSchema.parse({
        fullName: "  Mona Adel ",
        phone: "+20 100 123 4567",
        nationality: "eg",
      }),
    ).toEqual({ fullName: "Mona Adel", phone: "+201001234567", nationality: "EG" });
  });

  it("returns each wrong field with the checkout's code", () => {
    const result = touristDetailsSchema.safeParse({ fullName: "", phone: "0100", nationality: "" });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(fieldErrors(result.error)).toEqual({
      fullName: "invalid_name",
      phone: "invalid_phone",
      nationality: "invalid_nationality",
    });
  });
});

describe("cancellationRequestSchema (spec 0019 AC-12)", () => {
  const reference = "BK-7KQ2MX";

  it("trims the reason and normalizes line endings", () => {
    expect(
      cancellationRequestSchema.parse({ reference, reason: "  My plans changed\r\n " }),
    ).toEqual({
      reference,
      reason: "My plans changed",
    });
  });

  it("refuses an empty, too long, or system code reason as invalid_reason", () => {
    for (const reason of ["", "   ", "x".repeat(501), "seats_unavailable", "booking_cancelled"]) {
      const result = cancellationRequestSchema.safeParse({ reference, reason });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0]?.message).toBe("invalid_reason");
    }
    expect(
      cancellationRequestSchema.safeParse({ reference, reason: "x".repeat(500) }).success,
    ).toBe(true);
  });

  it("refuses a malformed reference", () => {
    expect(cancellationRequestSchema.safeParse({ reference: "nope", reason: "ok" }).success).toBe(
      false,
    );
  });

  it("counts a line break as one character, as the text box does, and turns tabs into spaces", () => {
    const crlf = String.fromCharCode(13, 10);
    const lines = `${"x".repeat(249)}${crlf}${"y".repeat(250)}`;
    const parsed = cancellationRequestSchema.safeParse({ reference, reason: lines });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.reason).toHaveLength(500);
    expect(
      cancellationRequestSchema.parse({
        reference,
        reason: `Plans${String.fromCharCode(9)}changed`,
      }).reason,
    ).toBe("Plans changed");
  });

  it("refuses hidden characters: controls and bidi overrides or isolates (security review)", () => {
    for (const code of [0x07, 0x1b, 0x85, 0x202a, 0x202e, 0x2066, 0x2069]) {
      const reason = `Plans${String.fromCodePoint(code)}changed`;
      const result = cancellationRequestSchema.safeParse({ reference, reason });
      expect(result.success, `U+${code.toString(16)}`).toBe(false);
      if (!result.success) expect(result.error.issues[0]?.message).toBe("invalid_reason");
    }
    // Arabic text and the right-to-left mark stay allowed.
    expect(
      cancellationRequestSchema.safeParse({
        reference,
        reason: `تغيّرت خططي${String.fromCodePoint(0x200f)}`,
      }).success,
    ).toBe(true);
  });
});
