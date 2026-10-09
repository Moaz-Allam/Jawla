import { describe, expect, it } from "vitest";
import { firstIssueCode } from "@/lib/auth/schemas";
import { bookingTotal } from "@/lib/bookings/pricing";
import { dbError } from "@/lib/db/errors";
import {
  createDeparturesSchema,
  firstDuplicate,
  isLocalDate,
  updateDepartureSchema,
} from "./schemas";
import { maxTravelers, seatState } from "./seats";
import { cairoParts, cairoToday, formatDepartureDay, formatDepartureTime } from "./time";

// Spec 0004 slice 03: departure input, Cairo time (Q16), seat wording (AC-7), totals (AC-9).

const TRIP_ID = "c0000000-0000-4000-8000-000000000001";

function code(result: { success: boolean; error?: Parameters<typeof firstIssueCode>[0] }) {
  return result.success ? null : firstIssueCode(result.error!);
}

describe("createDeparturesSchema (AC-2)", () => {
  const input = { tripId: TRIP_ID, dates: ["2026-10-16"], time: "07:00", seats: "10" };

  it("accepts real dates, a 24 hour time, and 1 to 500 seats", () => {
    expect(createDeparturesSchema.parse(input)).toEqual({
      tripId: TRIP_ID,
      dates: ["2026-10-16"],
      time: "07:00",
      seats: 10,
    });
    expect(createDeparturesSchema.parse({ ...input, seats: 500 }).seats).toBe(500);
  });

  it("refuses bad dates, times, seats, and batch sizes", () => {
    expect(code(createDeparturesSchema.safeParse({ ...input, dates: ["2026-02-30"] }))).toBe(
      "invalid_date",
    );
    expect(code(createDeparturesSchema.safeParse({ ...input, dates: [] }))).toBe("no_dates");
    const many = Array.from(
      { length: 31 },
      (_, i) => `2026-12-${String((i % 28) + 1).padStart(2, "0")}`,
    );
    expect(code(createDeparturesSchema.safeParse({ ...input, dates: many }))).toBe(
      "too_many_dates",
    );
    for (const time of ["7:00", "24:00", "07:60", ""]) {
      expect(code(createDeparturesSchema.safeParse({ ...input, time }))).toBe("invalid_time");
    }
    for (const seats of ["0", "501", "2.5", "", "ten"]) {
      expect(code(createDeparturesSchema.safeParse({ ...input, seats }))).toBe("invalid_seats");
    }
    expect(code(createDeparturesSchema.safeParse({ ...input, tripId: "x" }))).toBe("not_found");
  });

  it("finds the first repeated date", () => {
    expect(firstDuplicate(["2026-10-16", "2026-10-17", "2026-10-16"])).toBe("2026-10-16");
    expect(firstDuplicate(["2026-10-16", "2026-10-17"])).toBeNull();
  });
});

describe("updateDepartureSchema (AC-3, AC-4)", () => {
  it("allows 0 seats on an update", () => {
    expect(
      updateDepartureSchema.parse({ id: TRIP_ID, date: "2026-10-16", time: "09:30", seats: 0 }),
    ).toMatchObject({ seats: 0 });
  });
});

describe("isLocalDate", () => {
  it("knows leap years and month lengths", () => {
    expect(isLocalDate("2028-02-29")).toBe(true);
    expect(isLocalDate("2027-02-29")).toBe(false);
    expect(isLocalDate("2026-04-31")).toBe(false);
    expect(isLocalDate("2026-4-1")).toBe(false);
  });
});

describe("Cairo time (Q16)", () => {
  it("shows departures in Cairo time on both sides of the October clock change", () => {
    // Egypt is UTC+3 until the last Thursday of October, then UTC+2.
    expect(cairoParts("2026-10-16T04:00:00Z")).toEqual({ date: "2026-10-16", time: "07:00" });
    expect(cairoParts("2026-11-05T05:00:00Z")).toEqual({ date: "2026-11-05", time: "07:00" });
  });

  it("uses the Cairo date, not the UTC one, near midnight", () => {
    expect(cairoParts("2026-10-15T22:30:00Z")).toEqual({ date: "2026-10-16", time: "01:30" });
    expect(cairoToday(new Date("2026-10-15T22:30:00Z"))).toBe("2026-10-16");
  });

  it("formats the chip day and time in the page language with Western digits", () => {
    expect(formatDepartureDay("2026-10-16T04:00:00Z", "en")).toBe("Fri, Oct 16");
    expect(formatDepartureTime("2026-10-16T04:00:00Z", "en")).toBe("07:00");
    expect(formatDepartureTime("2026-10-16T04:00:00Z", "ar")).toBe("07:00");
    expect(formatDepartureDay("2026-10-16T04:00:00Z", "ar")).toMatch(/16/);
  });
});

describe("seat wording (AC-7, rule 2)", () => {
  it("says sold out, only N left at 3 or fewer, else N available", () => {
    expect(seatState(0)).toEqual({ kind: "sold_out" });
    expect(seatState(-1)).toEqual({ kind: "sold_out" });
    expect(seatState(1)).toEqual({ kind: "low", available: 1 });
    expect(seatState(3)).toEqual({ kind: "low", available: 3 });
    expect(seatState(4)).toEqual({ kind: "available", available: 4 });
  });

  it("caps travelers at 10 or what is left (AC-9)", () => {
    expect(maxTravelers(25)).toBe(10);
    expect(maxTravelers(4)).toBe(4);
    expect(maxTravelers(0)).toBe(0);
  });
});

describe("bookingTotal (AC-9, rule 2)", () => {
  it("charges children the child price, or the adult price when the trip has none", () => {
    expect(bookingTotal(2, 1, { adultPiasters: 150000, childPiasters: 90000 })).toBe(390000);
    expect(bookingTotal(2, 1, { adultPiasters: 150000, childPiasters: null })).toBe(450000);
    expect(bookingTotal(1, 0, { adultPiasters: 150000, childPiasters: 90000 })).toBe(150000);
  });

  it("refuses fractional or negative counts", () => {
    expect(() => bookingTotal(1.5, 0, { adultPiasters: 100, childPiasters: null })).toThrow();
    expect(() => bookingTotal(1, -1, { adultPiasters: 100, childPiasters: null })).toThrow();
  });
});

describe("dbError (spec 0004 guard details)", () => {
  it("returns the code and the JSON detail a guard attached", () => {
    expect(
      dbError({ code: "P0001", message: "allocation_below_floor", details: '{"floor": 6}' }),
    ).toEqual({ code: "allocation_below_floor", detail: { floor: 6 } });
    expect(
      dbError({ code: "P0001", message: "departure_exists", details: '{"date": "2026-10-16"}' }),
    ).toEqual({ code: "departure_exists", detail: { date: "2026-10-16" } });
  });

  it("drops plain text details and unknown codes", () => {
    expect(
      dbError({ code: "P0001", message: "departure_departed", details: "Already left." }),
    ).toEqual({ code: "departure_departed", detail: {} });
    expect(dbError({ code: "P0001", message: "something_else", details: "{}" })).toBeNull();
    expect(
      dbError({ code: "23505", message: 'duplicate key "departures_trip_scheduled_key"' }),
    ).toEqual({ code: "departure_exists", detail: {} });
  });
});
