// Spec 0034: the checkout's live total mirrors api.checkout_set_add_ons (pgTAP 207 checks the database).
import { describe, expect, it } from "vitest";

import {
  boughtAddOns,
  checkoutTotal,
  hasTwoPrices,
  offeredAddOns,
  paysEgyptian,
  pricePiasters,
  requiredPerTraveler,
} from "./add-ons";

const page = {
  en: [
    { key: "1:snorkel", text: "Snorkeling, if you want it", egp: 350, foreignEgp: 700 },
    { key: "1:typed_1", text: "Fishing trip", egp: 200, foreignEgp: 200 },
    { key: "bad key", text: "Nope", egp: 1, foreignEgp: 1 },
    { key: "2:camel", text: "Camel ride", egp: 1.5, foreignEgp: 2 },
  ],
  ar: [{ key: "1:snorkel", text: "الغطس" }],
};
const offered = offeredAddOns(page.en, page.ar);

describe("offeredAddOns", () => {
  it("reads a page's add-ons in piasters and leaves out anything malformed", () => {
    expect(offered).toEqual([
      {
        key: "1:snorkel",
        text: "Snorkeling, if you want it",
        textAr: "الغطس",
        egpPiasters: 35000,
        foreignPiasters: 70000,
        required: false,
        amount: 350,
        currency: "EGP",
        foreignAmount: 700,
        foreignCurrency: "EGP",
        priced: true,
      },
      {
        key: "1:typed_1",
        text: "Fishing trip",
        textAr: "Fishing trip",
        egpPiasters: 20000,
        foreignPiasters: 20000,
        required: false,
        amount: 200,
        currency: "EGP",
        foreignAmount: 200,
        foreignCurrency: "EGP",
        priced: true,
      },
    ]);
  });

  it("reads which add-ons every booking has (spec 0035)", () => {
    const [ticket] = offeredAddOns(
      [{ key: "2:typed_1", text: "Entry ticket", egp: 100, foreignEgp: 450, required: true }],
      [],
    );
    expect(ticket?.required).toBe(true);
  });

  it("prices dollars and euros in pounds at today's rate, as the database does (spec 0039)", () => {
    // 1 USD is EGP 50; 1 EUR is EGP 55.56.
    const rates = { USD: 200_000_000n, EUR: 180_000_000n };
    const [balloon, felucca] = offeredAddOns(
      [
        { key: "1:typed_1", text: "Balloon", egp: 3000, foreignEgp: 60, foreignCurrency: "USD" },
        {
          key: "1:typed_2",
          text: "Felucca",
          egp: 3,
          foreignEgp: 3,
          currency: "EUR",
          foreignCurrency: "EUR",
        },
      ],
      [],
      rates,
    );
    expect(balloon).toMatchObject({ egpPiasters: 300000, foreignPiasters: 300000, priced: true });
    // Two prices in two currencies, though the same pounds today.
    expect(hasTwoPrices(balloon!)).toBe(true);
    expect(felucca).toMatchObject({ egpPiasters: 16700, foreignPiasters: 16700 });
    expect(hasTwoPrices(felucca!)).toBe(false);
    expect(pricePiasters(60, "EUR", rates)).toBe(333300);
    expect(pricePiasters(60, "USD", {})).toBeNull();
    expect(pricePiasters(100_000, "USD", rates)).toBeNull();
  });

  it("has no total while a dollar price has no rate (spec 0039)", () => {
    const [balloon] = offeredAddOns(
      [
        {
          key: "1:typed_1",
          text: "Balloon",
          egp: 60,
          foreignEgp: 60,
          currency: "USD",
          foreignCurrency: "USD",
          required: true,
        },
      ],
      [],
    );
    expect(balloon?.priced).toBe(false);
    expect(
      checkoutTotal({
        seatsPiasters: 100000,
        nationalities: ["EG"],
        offered: [balloon!],
        chosen: [],
        promo: null,
      }),
    ).toBeNull();
    expect(requiredPerTraveler([balloon!])).toEqual({ low: 0, high: 0 });
  });

  it("finds nothing on a page from before spec 0034", () => {
    expect(offeredAddOns(undefined, undefined)).toEqual([]);
  });
});

describe("boughtAddOns", () => {
  it("reads the snapshot with both prices", () => {
    expect(
      boughtAddOns([
        {
          key: "1:snorkel",
          label: "A",
          label_ar: "ب",
          egp_piasters: 35000,
          foreign_piasters: 70000,
        },
        { key: "1:x", label: "A", label_ar: "ب", unit_piasters: 100 },
      ]),
    ).toEqual([
      { key: "1:snorkel", label: "A", labelAr: "ب", egpPiasters: 35000, foreignPiasters: 70000 },
    ]);
  });
});

describe("prices by nationality", () => {
  it("only Egyptians pay the Egyptian price", () => {
    expect(paysEgyptian("EG")).toBe(true);
    expect(paysEgyptian("DE")).toBe(false);
    expect(paysEgyptian(null)).toBe(false);
  });

  it("knows when an add-on has two prices", () => {
    expect(hasTwoPrices(offered[0]!)).toBe(true);
    expect(hasTwoPrices(offered[1]!)).toBe(false);
  });
});

describe("checkoutTotal", () => {
  const base = { seatsPiasters: 200000, offered, promo: null };

  it("always counts an activity every traveler has, ticked or not (spec 0035)", () => {
    const required = { ...offered[1]!, required: true };
    expect(
      checkoutTotal({
        ...base,
        offered: [offered[0]!, required],
        nationalities: ["EG"],
        chosen: [],
      }),
    ).toEqual({ addOnsPiasters: 20000, discountPiasters: 0, totalPiasters: 220000 });
  });

  it("charges each traveler the price for their own nationality", () => {
    expect(checkoutTotal({ ...base, nationalities: ["EG", "DE"], chosen: ["1:snorkel"] })).toEqual({
      addOnsPiasters: 105000,
      discountPiasters: 0,
      totalPiasters: 305000,
    });
  });

  it("shows no total while a two-price add-on waits for a nationality", () => {
    expect(checkoutTotal({ ...base, nationalities: ["EG", ""], chosen: ["1:snorkel"] })).toBe(null);
  });

  it("needs no nationality for an add-on that costs everyone the same", () => {
    expect(checkoutTotal({ ...base, nationalities: ["EG", null], chosen: ["1:typed_1"] })).toEqual({
      addOnsPiasters: 40000,
      discountPiasters: 0,
      totalPiasters: 240000,
    });
  });

  it("counts a key the trip does not sell as nothing", () => {
    expect(
      checkoutTotal({ ...base, nationalities: ["DE"], chosen: ["9:kayak"] })?.totalPiasters,
    ).toBe(200000);
  });

  it("takes the promo discount off the seats and the add-ons", () => {
    expect(
      checkoutTotal({
        ...base,
        nationalities: ["EG", "EG"],
        chosen: ["1:snorkel"],
        promo: { percent: 10, maxDiscountPiasters: null },
      }),
    ).toEqual({ addOnsPiasters: 70000, discountPiasters: 27000, totalPiasters: 243000 });
  });
});

describe("requiredPerTraveler (spec 0035 gap 3)", () => {
  it("adds up only the activities every traveler has, at their lower and higher prices", () => {
    const offered = offeredAddOns(
      [
        { key: "1:typed_1", text: "Entry ticket", egp: 100, foreignEgp: 500, required: true },
        { key: "1:typed_2", text: "Boat", egp: 300, foreignEgp: 300, required: true },
        { key: "2:camel", text: "Camel ride", egp: 900, foreignEgp: 900, required: false },
      ],
      null,
    );
    expect(requiredPerTraveler(offered)).toEqual({ low: 40000, high: 80000 });
  });

  it("is zero for a trip with nothing required, or no page", () => {
    expect(requiredPerTraveler(offeredAddOns(null, null))).toEqual({ low: 0, high: 0 });
  });
});
