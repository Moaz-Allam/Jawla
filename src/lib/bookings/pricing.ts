// Booking totals (rule 2, spec 0004 AC-9 and AC-13). Integer piasters only. The trip page uses this
// to show a live total; the hold function computes the real total again in the database from the
// trip's own prices, so nothing the browser shows or sends is ever charged.

export type TripPrices = {
  /** Adult price per person, piasters. */
  adultPiasters: number;
  /** Child price per person, piasters, or null when children pay the adult price (Q15). */
  childPiasters: number | null;
};

export function childUnitPiasters(prices: TripPrices): number {
  return prices.childPiasters ?? prices.adultPiasters;
}

/** adults × adult price + children × child price (the adult price when the trip has none). */
export function bookingTotal(adults: number, children: number, prices: TripPrices): number {
  if (!Number.isInteger(adults) || !Number.isInteger(children) || adults < 0 || children < 0) {
    throw new Error("Traveler counts must be whole numbers, zero or more.");
  }
  return adults * prices.adultPiasters + children * childUnitPiasters(prices);
}
