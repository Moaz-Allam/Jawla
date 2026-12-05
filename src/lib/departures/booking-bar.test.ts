import { describe, expect, it } from "vitest";
import { BOOKING_BAR_LABEL, bookingBarState } from "./booking-bar";

describe("bookingBarState (spec 0013 AC-14)", () => {
  it("is off when the trip has no bookable dates, even with a stale choice", () => {
    expect(bookingBarState({ departures: 0, dateChosen: false })).toBe("none");
    expect(bookingBarState({ departures: 0, dateChosen: true })).toBe("none");
  });

  it("asks to check availability until a date is chosen", () => {
    expect(bookingBarState({ departures: 3, dateChosen: false })).toBe("choose");
  });

  it("continues to the sheet once a date is chosen", () => {
    expect(bookingBarState({ departures: 3, dateChosen: true })).toBe("continue");
  });

  it("never labels the bar as a reserve action", () => {
    expect(Object.values(BOOKING_BAR_LABEL)).toEqual(["noDates", "checkAvailability", "continue"]);
  });
});
