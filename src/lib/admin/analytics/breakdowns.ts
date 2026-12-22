import { addDays, bucketStart, bucketStarts, type Grain } from "./period";
import { inRange, type BookingFact, type DateRange, type SettlementFact } from "./metrics";

// Admin dashboard plan, phase 2: the numbers behind the charts and the Analytics page. Pure, over
// the same facts as the key numbers, so a chart and a card never disagree.

/** A booking with what the breakdowns group by. Built by the queries; never holds contacts. */
export type BookingDetail = BookingFact & {
  id: string;
  departureId: string;
  tripId: string;
  tripTitle: string;
  agencyId: string;
  agencyName: string;
  destinationId: string | null;
  destinationName: string;
  nationality: string | null;
  locale: string;
  adults: number;
  children: number;
};

export type SettlementDetail = SettlementFact & { bookingId: string };

export type RefundFact = { bookingId: string; refundedDate: string; amountPiasters: number };

export type PaymentFact = {
  bookingId: string;
  createdDate: string;
  status: string;
  failureReason: string | null;
};

export type Filters = { agency: string | null; destination: string | null; trip: string | null };

export function matches(booking: BookingDetail, filters: Filters): boolean {
  return (
    (!filters.agency || booking.agencyId === filters.agency) &&
    (!filters.destination || booking.destinationId === filters.destination) &&
    (!filters.trip || booking.tripId === filters.trip)
  );
}

// ------------------------------------------------------------------------------------ series

export type SeriesPoint = { bucket: string; values: Record<string, number> };

/**
 * Booked value and commission kept per bucket, by the day each booking was confirmed. With
 * `basis: "travel"`, the value of bookings still confirmed or completed by their departure day
 * (what is delivered), and no commission line.
 */
export function valueSeries(
  range: DateRange,
  grain: Grain,
  bookings: readonly BookingDetail[],
  settlements: readonly SettlementDetail[],
  basis: "booked" | "travel",
): SeriesPoint[] {
  const points = new Map<string, Record<string, number>>(
    bucketStarts(range.from, range.to, grain).map((bucket) => [
      bucket,
      (basis === "booked" ? { value: 0, commission: 0 } : { value: 0 }) as Record<string, number>,
    ]),
  );
  if (basis === "booked") {
    for (const booking of bookings) {
      if (!inRange(booking.confirmedDate, range)) continue;
      points.get(bucketStart(booking.confirmedDate, grain))!.value! += booking.totalPiasters;
    }
    for (const settlement of settlements) {
      if (settlement.refunded || !inRange(settlement.confirmedDate, range)) continue;
      const point = points.get(bucketStart(settlement.confirmedDate, grain))!;
      point.commission = (point.commission ?? 0) + settlement.commissionPiasters;
    }
  } else {
    for (const booking of bookings) {
      if (booking.confirmedDate === null || booking.cancelled) continue;
      if (!inRange(booking.departsDate, range)) continue;
      points.get(bucketStart(booking.departsDate, grain))!.value! += booking.totalPiasters;
    }
  }
  return [...points].map(([bucket, values]) => ({ bucket, values }));
}

/** Bookings confirmed per bucket, split into those that stand and those cancelled since. */
export function outcomeSeries(
  range: DateRange,
  grain: Grain,
  bookings: readonly BookingFact[],
): SeriesPoint[] {
  const points = new Map(
    bucketStarts(range.from, range.to, grain).map((bucket) => [bucket, { kept: 0, cancelled: 0 }]),
  );
  for (const booking of bookings) {
    if (!inRange(booking.confirmedDate, range)) continue;
    const point = points.get(bucketStart(booking.confirmedDate, grain))!;
    if (booking.cancelled) point.cancelled += 1;
    else point.kept += 1;
  }
  return [...points].map(([bucket, values]) => ({ bucket, values }));
}

// ------------------------------------------------------------------------------------- ranks

export type Ranked = { key: string; label: string; value: number; count: number };

/**
 * Booked value of the period's confirmed bookings by a dimension, largest first; past `limit` the
 * rest fold into one "other" row (key `other`).
 */
export function rankBy(
  range: DateRange,
  bookings: readonly BookingDetail[],
  dimension: (booking: BookingDetail) => { key: string; label: string },
  limit = 8,
): Ranked[] {
  const groups = new Map<string, Ranked>();
  for (const booking of bookings) {
    if (!inRange(booking.confirmedDate, range)) continue;
    const { key, label } = dimension(booking);
    const entry = groups.get(key) ?? { key, label, value: 0, count: 0 };
    entry.value += booking.totalPiasters;
    entry.count += 1;
    groups.set(key, entry);
  }
  const sorted = [...groups.values()].sort(
    (a, b) => b.value - a.value || b.count - a.count || a.label.localeCompare(b.label),
  );
  if (sorted.length <= limit) return sorted;
  const rest = sorted.slice(limit - 1);
  return [
    ...sorted.slice(0, limit - 1),
    {
      key: "other",
      label: "",
      value: rest.reduce((sum, r) => sum + r.value, 0),
      count: rest.reduce((sum, r) => sum + r.count, 0),
    },
  ];
}

/** Share of booked value from the largest group, null with no value. */
export function concentration(ranked: readonly Ranked[]): number | null {
  const total = ranked.reduce((sum, r) => sum + r.value, 0);
  const top = ranked.find((r) => r.key !== "other");
  return total === 0 || !top ? null : top.value / total;
}

/** Counts of the period's confirmed bookings per fixed group, in the groups' own order. */
export function countBy<K extends string>(
  range: DateRange,
  bookings: readonly BookingDetail[],
  groups: readonly K[],
  groupOf: (booking: BookingDetail) => K | null,
): { key: K; count: number }[] {
  const counts = new Map(groups.map((g) => [g, 0]));
  for (const booking of bookings) {
    if (!inRange(booking.confirmedDate, range)) continue;
    const group = groupOf(booking);
    if (group !== null) counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return groups.map((key) => ({ key, count: counts.get(key) ?? 0 }));
}

export const LEAD_TIME_GROUPS = ["0-1", "2-7", "8-30", "31-90", "90+"] as const;
export type LeadTimeGroup = (typeof LEAD_TIME_GROUPS)[number];

/** Days from confirmation to departure, grouped (admin dashboard plan, "Booking lead time"). */
export function leadTimeGroup(booking: BookingFact): LeadTimeGroup | null {
  if (booking.confirmedDate === null) return null;
  const days = Math.round(
    (Date.parse(`${booking.departsDate}T00:00:00Z`) -
      Date.parse(`${booking.confirmedDate}T00:00:00Z`)) /
      86_400_000,
  );
  if (days <= 1) return "0-1";
  if (days <= 7) return "2-7";
  if (days <= 30) return "8-30";
  if (days <= 90) return "31-90";
  return "90+";
}

export const PARTY_GROUPS = ["1", "2", "3-4", "5-8", "9+"] as const;
export type PartyGroup = (typeof PARTY_GROUPS)[number];

export function partyGroup(booking: BookingFact): PartyGroup {
  if (booking.seats <= 1) return "1";
  if (booking.seats === 2) return "2";
  if (booking.seats <= 4) return "3-4";
  if (booking.seats <= 8) return "5-8";
  return "9+";
}

export const CANCELLERS = ["customer", "agency", "admin", "system"] as const;
export type Canceller = (typeof CANCELLERS)[number];

export function cancelledByGroup(booking: BookingFact): Canceller | null {
  if (!booking.cancelled) return null;
  return (CANCELLERS as readonly string[]).includes(booking.cancelledBy ?? "")
    ? (booking.cancelledBy as Canceller)
    : "system";
}

// --------------------------------------------------------------------------------- payments

export type PaymentSummary = {
  attempts: number;
  paid: number;
  failed: number;
  /** Paid (including later refunded) over paid plus failed, null with none ended. */
  successRate: number | null;
  failureReasons: { reason: string; count: number }[];
};

const PAID = new Set(["PAID", "REFUND_PENDING", "REFUNDED"]);

export function paymentSummary(range: DateRange, payments: readonly PaymentFact[]): PaymentSummary {
  const inPeriod = payments.filter((p) => inRange(p.createdDate, range));
  const paid = inPeriod.filter((p) => PAID.has(p.status)).length;
  const failedRows = inPeriod.filter((p) => p.status === "FAILED");
  const reasons = new Map<string, number>();
  for (const row of failedRows) {
    const reason = row.failureReason ?? "unknown";
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  return {
    attempts: inPeriod.length,
    paid,
    failed: failedRows.length,
    successRate: paid + failedRows.length === 0 ? null : paid / (paid + failedRows.length),
    failureReasons: [...reasons]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
  };
}

// ------------------------------------------------------------------------------- month table

export type MonthRow = {
  month: string;
  bookedValue: number;
  refunded: number;
  commissionKept: number;
  /** Commission kept ÷ booked value, null with no value. */
  takeRate: number | null;
  confirmedBookings: number;
  travellers: number;
};

function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return addDays(new Date(Date.UTC(y!, m!, 1)).toISOString().slice(0, 10), -1);
}

/** One row per calendar month from `from`'s month to `to`'s, oldest first. */
export function monthTable(
  range: DateRange,
  bookings: readonly BookingFact[],
  settlements: readonly SettlementFact[],
  refunds: readonly RefundFact[],
): MonthRow[] {
  return bucketStarts(range.from, range.to, "month").map((month) => {
    const span = { from: month, to: monthEnd(month) };
    const confirmed = bookings.filter((b) => inRange(b.confirmedDate, span));
    const bookedValue = confirmed.reduce((sum, b) => sum + b.totalPiasters, 0);
    const commissionKept = settlements
      .filter((s) => !s.refunded && inRange(s.confirmedDate, span))
      .reduce((sum, s) => sum + s.commissionPiasters, 0);
    return {
      month,
      bookedValue,
      refunded: refunds
        .filter((r) => inRange(r.refundedDate, span))
        .reduce((sum, r) => sum + r.amountPiasters, 0),
      commissionKept,
      takeRate: bookedValue === 0 ? null : commissionKept / bookedValue,
      confirmedBookings: confirmed.length,
      travellers: confirmed.reduce((sum, b) => sum + b.seats, 0),
    };
  });
}

// ------------------------------------------------------------------------------- departures

export type DepartureLoad = {
  departureId: string;
  departsAt: string;
  tripId: string;
  tripTitle: string;
  agencyName: string;
  /** Null for a trip with unlimited seats. */
  allocated: number | null;
  sold: number;
};

/** Seats sold over seats allocated across departures with a limit, null with none. */
export function seatsFilled(loads: readonly DepartureLoad[]): number | null {
  const limited = loads.filter((l) => l.allocated !== null && l.allocated > 0);
  const allocated = limited.reduce((sum, l) => sum + (l.allocated ?? 0), 0);
  return allocated === 0 ? null : limited.reduce((sum, l) => sum + l.sold, 0) / allocated;
}

// ---------------------------------------------------------------------------- reviews

export type ReviewStatRow = { month: string; rating: number; reviews: number };

export type RatingSummary = {
  reviews: number;
  /** Average stars, or null with no published review. */
  average: number | null;
  /** Count per star rating, 5 down to 1. */
  stars: { rating: 5 | 4 | 3 | 2 | 1; count: number }[];
  /** Average and count per month, oldest first. */
  months: { month: string; average: number; reviews: number }[];
};

/** Sums `api.admin_review_stats` rows (one per month and rating) into what the page shows. */
export function ratingSummary(rows: readonly ReviewStatRow[]): RatingSummary {
  const byStar = new Map<number, number>();
  const byMonth = new Map<string, { total: number; reviews: number }>();
  let total = 0;
  let reviews = 0;
  for (const row of rows) {
    byStar.set(row.rating, (byStar.get(row.rating) ?? 0) + row.reviews);
    const month = byMonth.get(row.month) ?? { total: 0, reviews: 0 };
    month.total += row.rating * row.reviews;
    month.reviews += row.reviews;
    byMonth.set(row.month, month);
    total += row.rating * row.reviews;
    reviews += row.reviews;
  }
  return {
    reviews,
    average: reviews === 0 ? null : total / reviews,
    stars: ([5, 4, 3, 2, 1] as const).map((rating) => ({ rating, count: byStar.get(rating) ?? 0 })),
    months: [...byMonth]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({ month, average: v.total / v.reviews, reviews: v.reviews })),
  };
}
