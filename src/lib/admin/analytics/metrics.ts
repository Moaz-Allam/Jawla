// Dashboard numbers (admin dashboard plan, "Metrics and definitions"). Pure: the queries turn rows
// into these facts with every timestamp already as its Cairo calendar date, so each definition lives
// here once and is unit tested. Money is in piasters; mandatory fees paid on site are never in a
// booking's total, so they are never in these sums.

export type BookingFact = {
  /** Cairo date the booking (its seat hold) was created. */
  createdDate: string;
  /** Cairo date it was confirmed (paid), else null. */
  confirmedDate: string | null;
  /** Cairo date of departure. */
  departsDate: string;
  cancelled: boolean;
  /** `customer`, `agency`, `admin`, or `system` (spec 0009). */
  cancelledBy: string | null;
  totalPiasters: number;
  seats: number;
};

export type SettlementFact = {
  /** Cairo date its booking was confirmed. */
  confirmedDate: string;
  commissionPiasters: number;
  /** The booking's confirming payment was refunded (`booking_refunded_at`). */
  refunded: boolean;
};

export type DateRange = { from: string; to: string };

export type Kpis = {
  /** Booking totals confirmed in the period (GMV). */
  bookedValue: number;
  /** Commission on settlements of bookings confirmed in the period that were not refunded. */
  commissionKept: number;
  confirmedBookings: number;
  travellers: number;
  /** Booked value ÷ confirmed bookings, null with none. */
  averageBookingValue: number | null;
  /** Bookings created in the period (each starts as a hold). */
  checkouts: number;
  /** Share of bookings created in the period that reached confirmed, null with none. */
  checkoutConversion: number | null;
  /** Share of bookings confirmed in the period that were later cancelled, null with none. */
  cancellationRate: number | null;
};

export function inRange(date: string | null, range: DateRange): date is string {
  return date !== null && date >= range.from && date <= range.to;
}

function ratio(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

export function computeKpis(
  range: DateRange,
  bookings: readonly BookingFact[],
  settlements: readonly SettlementFact[],
): Kpis {
  const confirmed = bookings.filter((b) => inRange(b.confirmedDate, range));
  const created = bookings.filter((b) => inRange(b.createdDate, range));
  const bookedValue = confirmed.reduce((sum, b) => sum + b.totalPiasters, 0);
  return {
    bookedValue,
    commissionKept: settlements
      .filter((s) => !s.refunded && inRange(s.confirmedDate, range))
      .reduce((sum, s) => sum + s.commissionPiasters, 0),
    confirmedBookings: confirmed.length,
    travellers: confirmed.reduce((sum, b) => sum + b.seats, 0),
    averageBookingValue: confirmed.length === 0 ? null : Math.round(bookedValue / confirmed.length),
    checkouts: created.length,
    checkoutConversion: ratio(
      created.filter((b) => b.confirmedDate !== null).length,
      created.length,
    ),
    cancellationRate: ratio(confirmed.filter((b) => b.cancelled).length, confirmed.length),
  };
}

export type Change =
  | { kind: "percent"; value: number }
  | { kind: "points"; value: number }
  | { kind: "new" }
  | { kind: "none" };

/** Change of an amount or a count: percent of the previous value; "new" when it was zero. */
export function amountChange(current: number | null, previous: number | null): Change {
  if (current === null || previous === null) return { kind: "none" };
  if (previous === 0) return current === 0 ? { kind: "none" } : { kind: "new" };
  return { kind: "percent", value: (current - previous) / previous };
}

/** Change of a rate (0 to 1): percentage points. */
export function rateChange(current: number | null, previous: number | null): Change {
  if (current === null || previous === null) return { kind: "none" };
  return { kind: "points", value: (current - previous) * 100 };
}
