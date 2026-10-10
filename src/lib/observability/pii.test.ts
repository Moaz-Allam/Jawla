import { describe, expect, it } from "vitest";
import { REDACTED, redactText, scrubPii, stripSensitiveParams } from "./pii";

// Rule 3 / spec 0001 AC-21: tourist PII never reaches logs or analytics.
describe("scrubPii", () => {
  it("drops PII-named attributes in any casing", () => {
    expect(
      scrubPii({
        fullName: "Mona Ali",
        customerName: "Mona Ali",
        leadTravelerName: "Mona Ali",
        lead_traveler_email: "mona@example.com",
        phoneNumber: "+20 100 123 4567",
        contactNumber: "01001234567",
        whatsapp: "01001234567",
        travelerNationality: "Egyptian",
        passportNo: "A1234567",
        bookingReference: "BK-00231",
        travelers: 2,
      }),
    ).toEqual({ bookingReference: "BK-00231", travelers: 2 });
  });

  it("drops password attributes (spec 0002 AC-16)", () => {
    expect(
      scrubPii({
        temporaryPassword: "Abcdefgh23456789",
        new_password: "x",
        password: "y",
        userId: "u1",
      }),
    ).toEqual({ userId: "u1" });
  });

  it("redacts email- and phone-looking values under innocent keys", () => {
    expect(
      scrubPii({ note: "call +201001234567", contact_ok: "a@b.co", route: "/checkout" }),
    ).toEqual({
      note: REDACTED,
      route: "/checkout",
    });
    expect(scrubPii({ note: "customer: a@b.co" })).toEqual({ note: REDACTED });
  });

  it("keeps dates, timestamps, UUIDs, and ordinary operational values", () => {
    expect(
      scrubPii({
        seats: 3,
        departureId: "dep_42",
        departsAt: "2026-10-07T10:00:00Z",
        departureDate: "2026-10-07",
        holdId: "550e8400-e29b-41d4-a716-446655440000",
        amountPiasters: 600000,
        ok: true,
        reason: null,
      }),
    ).toEqual({
      seats: 3,
      departureId: "dep_42",
      departsAt: "2026-10-07T10:00:00Z",
      departureDate: "2026-10-07",
      holdId: "550e8400-e29b-41d4-a716-446655440000",
      amountPiasters: 600000,
      ok: true,
      reason: null,
    });
  });
});

describe("stripSensitiveParams", () => {
  it("removes token/email/phone/code query params from absolute and relative URLs", () => {
    expect(
      stripSensitiveParams("https://leal.world/ar/booking?ref=BK-1&token=abc&email=a%40b.co"),
    ).toBe("https://leal.world/ar/booking?ref=BK-1");
    expect(stripSensitiveParams("/booking?code=123456&ref=BK-1")).toBe("/booking?ref=BK-1");
  });

  it("leaves other values untouched", () => {
    expect(stripSensitiveParams("https://leal.world/trips/siwa?ref=BK-1")).toBe(
      "https://leal.world/trips/siwa?ref=BK-1",
    );
    expect(stripSensitiveParams("not a url")).toBe("not a url");
  });
});

describe("redactText", () => {
  it("redacts messages that embed contact details", () => {
    expect(redactText("Booking failed for mona@example.com")).toBe(REDACTED);
    expect(redactText("Agency called back on 0100 123 4567")).toBe(REDACTED);
  });

  it("keeps ordinary messages", () => {
    expect(redactText("Hold expired for BK-00231 after 10 minutes")).toBe(
      "Hold expired for BK-00231 after 10 minutes",
    );
  });
});
