import { describe, expect, it } from "vitest";
import { bookingSubtotal, promoDiscount } from "./discount";

// The same examples as pgTAP 197, so the display copy and the database agree.
describe("promo discount (spec 0032)", () => {
  it("rounds down to a whole pound", () => {
    // 3 x EGP 1,450 = EGP 4,350; 15% = EGP 652.50 -> EGP 652.
    expect(promoDiscount(435000, 15, null)).toBe(65200);
  });

  it("is capped by the largest discount", () => {
    expect(promoDiscount(435000, 50, 50000)).toBe(50000);
    expect(promoDiscount(100000, 10, 50000)).toBe(10000);
  });

  it("can round to nothing on a tiny subtotal", () => {
    expect(promoDiscount(5000, 1, null)).toBe(0);
  });

  it("adds adults and children from the snapshot", () => {
    expect(
      bookingSubtotal({
        adults: 2,
        children: 1,
        adultPricePiasters: 150000,
        childPricePiasters: 90000,
        groupPricePiasters: null,
      }),
    ).toBe(390000);
  });

  it("takes one price for the whole group as it is, however many come (spec 0033)", () => {
    const group = {
      adultPricePiasters: null,
      childPricePiasters: null,
      groupPricePiasters: 1800000,
    };
    expect(bookingSubtotal({ adults: 2, children: 1, ...group })).toBe(1800000);
    expect(bookingSubtotal({ adults: 6, children: 0, ...group })).toBe(1800000);
  });
});
