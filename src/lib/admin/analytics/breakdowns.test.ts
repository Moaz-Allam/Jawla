import { describe, expect, it } from "vitest";
import {
  ratingSummary,
  type BookingDetail,
  cancelledByGroup,
  concentration,
  countBy,
  LEAD_TIME_GROUPS,
  leadTimeGroup,
  matches,
  monthTable,
  outcomeSeries,
  partyGroup,
  paymentSummary,
  rankBy,
  seatsFilled,
  valueSeries,
} from "./breakdowns";

const booking = (over: Partial<BookingDetail>): BookingDetail => ({
  id: "b",
  departureId: "d",
  tripId: "t1",
  tripTitle: "Dahab day",
  agencyId: "a1",
  agencyName: "Nile",
  destinationId: "x1",
  destinationName: "Dahab",
  nationality: "EG",
  locale: "en",
  adults: 2,
  children: 0,
  createdDate: "2026-12-10",
  confirmedDate: "2026-12-10",
  departsDate: "2026-12-20",
  cancelled: false,
  cancelledBy: null,
  totalPiasters: 100_000,
  seats: 2,
  ...over,
});
const range = { from: "2026-12-01", to: "2026-12-31" };

describe("series", () => {
  it("adds booked value and commission kept per bucket, empty buckets as zero", () => {
    const points = valueSeries(
      { from: "2026-12-08", to: "2026-12-10" },
      "day",
      [booking({}), booking({ confirmedDate: "2026-12-08", totalPiasters: 5 })],
      [
        { bookingId: "b", confirmedDate: "2026-12-10", commissionPiasters: 10, refunded: false },
        { bookingId: "c", confirmedDate: "2026-12-10", commissionPiasters: 99, refunded: true },
      ],
      "booked",
    );
    expect(points).toEqual([
      { bucket: "2026-12-08", values: { value: 5, commission: 0 } },
      { bucket: "2026-12-09", values: { value: 0, commission: 0 } },
      { bucket: "2026-12-10", values: { value: 100_000, commission: 10 } },
    ]);
  });

  it("counts value by travel date only for bookings that still stand", () => {
    const points = valueSeries(
      { from: "2026-12-20", to: "2026-12-20" },
      "day",
      [
        booking({}),
        booking({ cancelled: true, cancelledBy: "customer" }),
        booking({ confirmedDate: null }),
      ],
      [],
      "travel",
    );
    expect(points).toEqual([{ bucket: "2026-12-20", values: { value: 100_000 } }]);
  });

  it("splits confirmed bookings into standing and cancelled", () => {
    const points = outcomeSeries({ from: "2026-12-07", to: "2026-12-13" }, "week", [
      booking({}),
      booking({ cancelled: true }),
    ]);
    expect(points).toEqual([{ bucket: "2026-12-07", values: { kept: 1, cancelled: 1 } }]);
  });
});

describe("ranks and groups", () => {
  it("ranks by booked value and folds the rest", () => {
    const bookings = ["a", "b", "c"].map((id, i) =>
      booking({ agencyId: id, agencyName: id.toUpperCase(), totalPiasters: (i + 1) * 100 }),
    );
    const ranked = rankBy(range, bookings, (b) => ({ key: b.agencyId, label: b.agencyName }), 2);
    expect(ranked).toEqual([
      { key: "c", label: "C", value: 300, count: 1 },
      { key: "other", label: "", value: 300, count: 2 },
    ]);
    expect(concentration(ranked)).toBe(0.5);
    expect(concentration([])).toBeNull();
  });

  it("groups lead time, party size, and who cancelled", () => {
    expect(leadTimeGroup(booking({ departsDate: "2026-12-11" }))).toBe("0-1");
    expect(leadTimeGroup(booking({ departsDate: "2026-12-17" }))).toBe("2-7");
    expect(leadTimeGroup(booking({ departsDate: "2027-01-09" }))).toBe("8-30");
    expect(leadTimeGroup(booking({ departsDate: "2027-03-10" }))).toBe("31-90");
    expect(leadTimeGroup(booking({ departsDate: "2027-06-10" }))).toBe("90+");
    expect(leadTimeGroup(booking({ confirmedDate: null }))).toBeNull();
    expect(partyGroup(booking({ seats: 4 }))).toBe("3-4");
    expect(partyGroup(booking({ seats: 12 }))).toBe("9+");
    expect(cancelledByGroup(booking({}))).toBeNull();
    expect(cancelledByGroup(booking({ cancelled: true, cancelledBy: "agency" }))).toBe("agency");
    expect(cancelledByGroup(booking({ cancelled: true, cancelledBy: null }))).toBe("system");
    expect(
      countBy(
        range,
        [booking({}), booking({ departsDate: "2027-06-10" })],
        LEAD_TIME_GROUPS,
        leadTimeGroup,
      ),
    ).toEqual([
      { key: "0-1", count: 0 },
      { key: "2-7", count: 0 },
      { key: "8-30", count: 1 },
      { key: "31-90", count: 0 },
      { key: "90+", count: 1 },
    ]);
  });

  it("filters by agency, destination, and trip", () => {
    const b = booking({});
    expect(matches(b, { agency: "a1", destination: null, trip: null })).toBe(true);
    expect(matches(b, { agency: null, destination: "x2", trip: null })).toBe(false);
    expect(matches(b, { agency: null, destination: null, trip: "t1" })).toBe(true);
  });
});

describe("payments, months, seats", () => {
  it("counts payment success among ended attempts and lists failure reasons", () => {
    const summary = paymentSummary(range, [
      { bookingId: "1", createdDate: "2026-12-02", status: "PAID", failureReason: null },
      { bookingId: "2", createdDate: "2026-12-02", status: "REFUNDED", failureReason: null },
      { bookingId: "3", createdDate: "2026-12-02", status: "FAILED", failureReason: "expired" },
      { bookingId: "4", createdDate: "2026-12-02", status: "PENDING", failureReason: null },
      { bookingId: "5", createdDate: "2026-11-02", status: "FAILED", failureReason: "cancelled" },
    ]);
    expect(summary).toEqual({
      attempts: 4,
      paid: 2,
      failed: 1,
      successRate: 2 / 3,
      failureReasons: [{ reason: "expired", count: 1 }],
    });
  });

  it("builds one row per month with take rate", () => {
    const rows = monthTable(
      { from: "2026-11-15", to: "2026-12-31" },
      [booking({}), booking({ confirmedDate: "2026-11-20", totalPiasters: 50_000, seats: 1 })],
      [{ confirmedDate: "2026-12-10", commissionPiasters: 10_000, refunded: false }],
      [{ bookingId: "x", refundedDate: "2026-12-11", amountPiasters: 7 }],
    );
    expect(rows).toEqual([
      {
        month: "2026-11-01",
        bookedValue: 50_000,
        refunded: 0,
        commissionKept: 0,
        takeRate: 0,
        confirmedBookings: 1,
        travellers: 1,
      },
      {
        month: "2026-12-01",
        bookedValue: 100_000,
        refunded: 7,
        commissionKept: 10_000,
        takeRate: 0.1,
        confirmedBookings: 1,
        travellers: 2,
      },
    ]);
  });

  it("fills seats only across departures with a limit", () => {
    const load = { departureId: "d", departsAt: "", tripId: "t", tripTitle: "", agencyName: "" };
    expect(
      seatsFilled([
        { ...load, allocated: 10, sold: 5 },
        { ...load, allocated: null, sold: 40 },
        { ...load, allocated: 10, sold: 10 },
      ]),
    ).toBe(0.75);
    expect(seatsFilled([{ ...load, allocated: null, sold: 3 }])).toBeNull();
  });
});

describe("ratingSummary", () => {
  it("sums stars and months and averages them", () => {
    const summary = ratingSummary([
      { month: "2026-11-01", rating: 4, reviews: 2 },
      { month: "2026-10-01", rating: 5, reviews: 1 },
      { month: "2026-11-01", rating: 3, reviews: 1 },
    ]);
    expect(summary.reviews).toBe(4);
    expect(summary.average).toBe(4);
    expect(summary.stars).toEqual([
      { rating: 5, count: 1 },
      { rating: 4, count: 2 },
      { rating: 3, count: 1 },
      { rating: 2, count: 0 },
      { rating: 1, count: 0 },
    ]);
    expect(summary.months).toEqual([
      { month: "2026-10-01", average: 5, reviews: 1 },
      { month: "2026-11-01", average: 11 / 3, reviews: 3 },
    ]);
  });

  it("has no average without reviews", () => {
    expect(ratingSummary([]).average).toBeNull();
  });
});
