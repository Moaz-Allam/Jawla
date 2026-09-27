import { describe, expect, it } from "vitest";
import { REDACTED, scrubPii } from "./pii";

// Rule 3 / spec 0001 AC-21: tourist PII never reaches logs or analytics.
describe("scrubPii", () => {
  it("drops PII-named attributes", () => {
    expect(
      scrubPii({
        fullName: "Mona Ali",
        email: "mona@example.com",
        phone: "+20 100 123 4567",
        whatsapp: "01001234567",
        nationality: "EG",
        lead_traveler_name: "Mona",
        bookingReference: "BK-00231",
        travelers: 2,
      }),
    ).toEqual({ bookingReference: "BK-00231", travelers: 2 });
  });

  it("redacts email- and phone-looking values under innocent keys", () => {
    expect(scrubPii({ note: "call +201001234567", contact: "a@b.co", route: "/checkout" })).toEqual(
      {
        note: REDACTED,
        contact: REDACTED,
        route: "/checkout",
      },
    );
  });

  it("keeps ordinary operational values", () => {
    expect(scrubPii({ seats: 3, departureId: "dep_42", ok: true, reason: null })).toEqual({
      seats: 3,
      departureId: "dep_42",
      ok: true,
      reason: null,
    });
  });
});
