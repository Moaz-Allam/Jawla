import { describe, expect, it } from "vitest";
import { firstIssueCode } from "@/lib/auth/schemas";
import { dbError } from "@/lib/db/errors";
import {
  cheapestOpenDate,
  openPriceRange,
  openPricesDiffer,
  pricedAsCheapestDate,
  sellingPrices,
  shownPrice,
} from "./prices";
import { createDeparturesSchema, datePricePiasters, updateDepartureSchema } from "./schemas";

// Spec 0024 (a price per date): the editor's price input, the display mirror of
// `private.date_prices`, and the "From" price every listing shows (AC-5 to AC-10).

const TRIP_ID = "c0000000-0000-4000-8000-000000000001";
const DEP_ID = "f0000000-0000-4000-8000-000000000001";

function code(result: { success: boolean; error?: Parameters<typeof firstIssueCode>[0] }) {
  return result.success ? null : firstIssueCode(result.error!);
}

describe("date price input (AC-10)", () => {
  const add = { tripId: TRIP_ID, dates: ["2026-12-30"], time: "07:00", seats: "10" };
  const edit = { id: DEP_ID, date: "2026-12-30", time: "07:00", seats: "10" };

  it("takes optional whole pounds; empty follows the trip", () => {
    expect(createDeparturesSchema.parse({ ...add, adultPriceEgp: "1,600" })).toMatchObject({
      adultPriceEgp: 1600,
      childPriceEgp: null,
    });
    expect(
      updateDepartureSchema.parse({ ...edit, adultPriceEgp: "", childPriceEgp: "" }),
    ).toMatchObject({ adultPriceEgp: null, childPriceEgp: null });
    expect(datePricePiasters(1600)).toBe(160000);
    expect(datePricePiasters(null)).toBeUndefined();
  });

  it("refuses prices that are not 1 to 1,000,000 whole pounds", () => {
    for (const adultPriceEgp of ["0", "12.5", "1000001", "abc"]) {
      expect(code(createDeparturesSchema.safeParse({ ...add, adultPriceEgp }))).toBe(
        "invalid_price",
      );
    }
    expect(code(updateDepartureSchema.safeParse({ ...edit, childPriceEgp: "-1" }))).toBe(
      "invalid_child_price",
    );
  });

  it("refuses a child price above the adult price when both are typed", () => {
    expect(
      code(
        createDeparturesSchema.safeParse({ ...add, adultPriceEgp: "900", childPriceEgp: "1000" }),
      ),
    ).toBe("child_price_above_adult");
    expect(
      code(
        updateDepartureSchema.safeParse({ ...edit, adultPriceEgp: "900", childPriceEgp: "900" }),
      ),
    ).toBeNull();
  });

  it("knows the database's new refusals and the date they name", () => {
    expect(
      dbError({ code: "P0001", message: "date_price_conflict", details: '{"date":"2026-12-30"}' }),
    ).toEqual({ code: "date_price_conflict", detail: { date: "2026-12-30" } });
    expect(dbError({ code: "P0001", message: "no_child_price" })?.code).toBe("no_child_price");
  });
});

describe("sellingPrices mirrors private.date_prices", () => {
  const withChild = { adultPiasters: 150000, childPiasters: 90000 };
  const adultOnly = { adultPiasters: 100000, childPiasters: null };
  const own = (adult: number | null, child: number | null) => ({
    adultPricePiasters: adult,
    childPricePiasters: child,
  });

  it("follows the trip without its own prices", () => {
    expect(sellingPrices(withChild, own(null, null))).toEqual({
      adultPiasters: 150000,
      childPiasters: 90000,
    });
  });

  it("takes each own price it has", () => {
    expect(sellingPrices(withChild, own(160000, null))).toEqual({
      adultPiasters: 160000,
      childPiasters: 90000,
    });
    expect(sellingPrices(withChild, own(160000, 100000))).toEqual({
      adultPiasters: 160000,
      childPiasters: 100000,
    });
  });

  it("charges children the adult price when the trip has no child price", () => {
    expect(sellingPrices(adultOnly, own(120000, 50000))).toEqual({
      adultPiasters: 120000,
      childPiasters: 120000,
    });
  });

  it("is null when neither has an adult price", () => {
    expect(sellingPrices({ adultPiasters: null, childPiasters: null }, own(null, null))).toBeNull();
  });
});

describe("the From price (AC-6 to AC-9)", () => {
  const date = (available: number, adultPiasters: number, childPiasters = adultPiasters) => ({
    available,
    adultPiasters,
    childPiasters,
  });

  it("ranges over open dates only", () => {
    expect(openPriceRange([date(0, 50000), date(3, 120000), date(1, 160000)])).toEqual({
      min: 120000,
      max: 160000,
    });
    expect(openPriceRange([date(0, 50000)])).toBeNull();
    expect(openPriceRange([])).toBeNull();
  });

  it("shows the lowest open price, with From only when prices differ", () => {
    expect(shownPrice(150000, { min: 120000, max: 160000 })).toEqual({
      piasters: 120000,
      from: true,
    });
    expect(shownPrice(150000, { min: 160000, max: 160000 })).toEqual({
      piasters: 160000,
      from: false,
    });
    expect(shownPrice(150000, undefined)).toEqual({ piasters: 150000, from: false });
  });

  it("prices a trip as its cheapest open date", () => {
    const trip = {
      price_per_person_piasters: 150000,
      child_price_per_person_piasters: 90000,
      child_max_age: 11,
    };
    const dates = [date(0, 100000, 80000), date(2, 130000, 85000), date(2, 170000, 95000)];
    expect(cheapestOpenDate(dates)).toBe(dates[1]);
    expect(pricedAsCheapestDate(trip, dates)).toEqual({
      trip: { ...trip, price_per_person_piasters: 130000, child_price_per_person_piasters: 85000 },
      from: true,
    });
    expect(pricedAsCheapestDate(trip, [])).toEqual({ trip, from: false });
    expect(
      pricedAsCheapestDate(
        { ...trip, child_price_per_person_piasters: null, child_max_age: null },
        [date(1, 130000)],
      ).trip.child_price_per_person_piasters,
    ).toBeNull();
  });

  it("reads a child price that differs between same priced dates as From (security review)", () => {
    const trip = {
      price_per_person_piasters: 100000,
      child_price_per_person_piasters: 60000,
      child_max_age: 11,
    };
    const dates = [date(2, 100000, 80000), date(2, 100000, 50000), date(0, 100000, 10000)];
    expect(openPricesDiffer(dates)).toBe(true);
    expect(openPricesDiffer([dates[0]!, dates[2]!])).toBe(false);
    expect(cheapestOpenDate(dates)).toBe(dates[1]);
    expect(pricedAsCheapestDate(trip, dates)).toEqual({
      trip: { ...trip, child_price_per_person_piasters: 50000 },
      from: true,
    });
  });
});
