// The promo discount (spec 0032), mirrored from `private.promo_discount` for display only: the
// database computes the real one on the booking (rule 2). Integer piasters.

/** The subtotal x percent, rounded down to a whole pound, then capped by the largest discount. */
export function promoDiscount(
  subtotalPiasters: number,
  percent: number,
  maxDiscountPiasters: number | null,
): number {
  const raw = Math.floor((subtotalPiasters * percent) / 100 / 100) * 100;
  return maxDiscountPiasters === null ? raw : Math.min(raw, maxDiscountPiasters);
}

/** The price before the discount, from a booking's snapshot. */
export function bookingSubtotal(booking: {
  adults: number;
  children: number;
  adultPricePiasters: number;
  childPricePiasters: number;
}): number {
  return (
    booking.adults * booking.adultPricePiasters + booking.children * booking.childPricePiasters
  );
}
