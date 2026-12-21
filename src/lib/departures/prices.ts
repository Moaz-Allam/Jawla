// Spec 0024 (a price per date): display helpers. The database decides what a date sells at
// (`private.date_prices`) and what a hold is charged (rule 2); these only mirror that rule for
// screens that already hold the numbers, and pick the "From" price.

export type TripPriceBase = {
  /** The trip's adult price, piasters (null on an unpriced draft). */
  adultPiasters: number | null;
  /** The trip's child price, piasters, or null when children pay the adult price. */
  childPiasters: number | null;
};

export type DateOwnPrices = {
  adultPricePiasters: number | null;
  childPricePiasters: number | null;
};

/**
 * The prices a date sells at, as `private.date_prices` computes them: its own adult price, else the
 * trip's; the adult price for children when the trip has no child price, else the date's own child
 * price, else the trip's. Null when neither the date nor the trip has an adult price.
 */
export function sellingPrices(
  trip: TripPriceBase,
  date: DateOwnPrices,
): { adultPiasters: number; childPiasters: number } | null {
  const adult = date.adultPricePiasters ?? trip.adultPiasters;
  if (adult === null) return null;
  const child =
    trip.childPiasters === null ? adult : (date.childPricePiasters ?? trip.childPiasters);
  return { adultPiasters: adult, childPiasters: child };
}

export type PriceRange = { min: number; max: number };

/**
 * The lowest and highest adult price among dates that are open (a free seat), or null when none is.
 * Cards, the trip page, Compare, and the JSON-LD offer all use this same rule (AC-5 to AC-9).
 */
export function openPriceRange(
  dates: readonly { available: number; adultPiasters: number }[],
): PriceRange | null {
  let range: PriceRange | null = null;
  for (const date of dates) {
    if (date.available <= 0) continue;
    range = range
      ? {
          min: Math.min(range.min, date.adultPiasters),
          max: Math.max(range.max, date.adultPiasters),
        }
      : { min: date.adultPiasters, max: date.adultPiasters };
  }
  return range;
}

/** The price a listing shows: the lowest open date's, with "From" when open dates differ. */
export function shownPrice(
  tripAdultPiasters: number,
  range: PriceRange | null | undefined,
): { piasters: number; from: boolean } {
  if (!range) return { piasters: tripAdultPiasters, from: false };
  return { piasters: range.min, from: range.min !== range.max };
}

/**
 * The open date with the lowest adult price (then the lowest child price; the first such one), or
 * null when no date is open.
 * The trip page and Compare show its prices as the "From" price.
 */
export function cheapestOpenDate<
  T extends { available: number; adultPiasters: number; childPiasters?: number },
>(dates: readonly T[]): T | null {
  let cheapest: T | null = null;
  for (const date of dates) {
    if (date.available <= 0) continue;
    if (
      cheapest === null ||
      date.adultPiasters < cheapest.adultPiasters ||
      (date.adultPiasters === cheapest.adultPiasters &&
        (date.childPiasters ?? 0) < (cheapest.childPiasters ?? 0))
    ) {
      cheapest = date;
    }
  }
  return cheapest;
}

/**
 * Whether open dates sell at different prices, adult or child (security review 2026-12-21: a child
 * price that differs between dates with the same adult price still makes the shown price a "From").
 */
export function openPricesDiffer(
  dates: readonly { available: number; adultPiasters: number; childPiasters?: number }[],
): boolean {
  const seen = new Set<string>();
  for (const date of dates) {
    if (date.available <= 0) continue;
    seen.add(`${date.adultPiasters}/${date.childPiasters ?? ""}`);
  }
  return seen.size > 1;
}

/**
 * A trip's price fields as of its lowest open date (for `priceView`), and whether open dates'
 * prices differ ("From"). Without an open date the trip's own fields, unchanged.
 */
export function pricedAsCheapestDate<
  T extends {
    price_per_person_piasters: number | null;
    child_price_per_person_piasters: number | null;
    child_max_age: number | null;
  },
>(
  trip: T,
  dates: readonly { available: number; adultPiasters: number; childPiasters: number }[],
): { trip: T; from: boolean } {
  const cheapest = cheapestOpenDate(dates);
  if (!cheapest) return { trip, from: false };
  return {
    trip: {
      ...trip,
      price_per_person_piasters: cheapest.adultPiasters,
      child_price_per_person_piasters: trip.child_max_age === null ? null : cheapest.childPiasters,
    },
    from: openPricesDiffer(dates),
  };
}
