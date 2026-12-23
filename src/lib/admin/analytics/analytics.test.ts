import { describe, expect, it } from "vitest";
import { amountChange, computeKpis, rateChange, type BookingFact } from "./metrics";
import {
  addDays,
  bucketStart,
  bucketStarts,
  daySpan,
  grainFor,
  parsePeriod,
  periodQuery,
} from "./period";
import { customerCounts, instantWindow, owedTotals, readAll } from "./queries";

describe("period", () => {
  const today = "2026-12-22";

  it("defaults to the last 30 days, today included, with the 30 days before it", () => {
    const period = parsePeriod({}, today);
    expect(period).toMatchObject({
      range: "30d",
      from: "2026-11-23",
      to: today,
      days: 30,
      previous: { from: "2026-10-24", to: "2026-11-22" },
      grain: "day",
    });
    expect(periodQuery(period)).toEqual({});
  });

  it("reads each preset", () => {
    expect(parsePeriod({ range: "7d" }, today)).toMatchObject({ from: "2026-12-16", days: 7 });
    expect(parsePeriod({ range: "90d" }, today)).toMatchObject({ days: 90, grain: "week" });
    expect(parsePeriod({ range: "12m" }, today)).toMatchObject({
      from: "2025-12-23",
      days: 365,
      grain: "month",
    });
    expect(parsePeriod({ range: "ytd" }, today)).toMatchObject({ from: "2026-01-01" });
    expect(periodQuery(parsePeriod({ range: "7d" }, today))).toEqual({ range: "7d" });
  });

  it("takes a valid custom span and ignores a bad one", () => {
    const custom = parsePeriod({ from: "2026-12-01", to: "2026-12-10", range: "7d" }, today);
    expect(custom).toMatchObject({ range: "custom", days: 10 });
    expect(custom.previous).toEqual({ from: "2026-11-21", to: "2026-11-30" });
    expect(periodQuery(custom)).toEqual({ from: "2026-12-01", to: "2026-12-10" });
    expect(parsePeriod({ from: "2026-12-10", to: "2026-12-01" }, today).range).toBe("30d");
    expect(parsePeriod({ from: "2026-12-01", to: "2026-12-31" }, today).range).toBe("30d");
    expect(parsePeriod({ from: "2026-02-30", to: "2026-03-01" }, today).range).toBe("30d");
    expect(parsePeriod({ range: "nope" }, today).range).toBe("30d");
  });

  it("counts days and picks buckets", () => {
    expect(daySpan("2026-03-01", "2026-03-01")).toBe(1);
    // Across the spring clock change in Egypt (last Friday of April) days stay whole.
    expect(daySpan("2026-04-20", "2026-05-05")).toBe(16);
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(grainFor(31)).toBe("day");
    expect(grainFor(32)).toBe("week");
    expect(grainFor(121)).toBe("month");
    expect(bucketStart("2026-12-24", "week")).toBe("2026-12-21"); // Thursday → Monday
    expect(bucketStart("2026-12-21", "week")).toBe("2026-12-21");
    expect(bucketStart("2026-12-24", "month")).toBe("2026-12-01");
    expect(bucketStarts("2026-11-20", "2027-01-05", "month")).toEqual([
      "2026-11-01",
      "2026-12-01",
      "2027-01-01",
    ]);
    expect(bucketStarts("2026-12-20", "2026-12-22", "day")).toHaveLength(3);
  });
});

describe("metrics", () => {
  const booking = (over: Partial<BookingFact>): BookingFact => ({
    createdDate: "2026-12-10",
    confirmedDate: "2026-12-10",
    departsDate: "2026-12-30",
    cancelled: false,
    cancelledBy: null,
    totalPiasters: 100_000,
    seats: 2,
    ...over,
  });
  const range = { from: "2026-12-01", to: "2026-12-31" };

  it("adds up the period's bookings by their own dates", () => {
    const kpis = computeKpis(
      range,
      [
        booking({}),
        booking({ totalPiasters: 50_000, seats: 1, cancelled: true, cancelledBy: "customer" }),
        // Created in the period, never paid: a checkout, not a booking.
        booking({ confirmedDate: null }),
        // Created before, confirmed inside: booked in the period, not a checkout of it.
        booking({ createdDate: "2026-11-30", confirmedDate: "2026-12-01" }),
        // Outside.
        booking({ createdDate: "2026-11-01", confirmedDate: "2026-11-01" }),
      ],
      [
        { confirmedDate: "2026-12-10", commissionPiasters: 10_000, refunded: false },
        { confirmedDate: "2026-12-10", commissionPiasters: 5_000, refunded: true },
        { confirmedDate: "2026-11-10", commissionPiasters: 7_000, refunded: false },
      ],
    );
    expect(kpis).toEqual({
      bookedValue: 250_000,
      commissionKept: 10_000,
      confirmedBookings: 3,
      travellers: 5,
      averageBookingValue: 83_333,
      checkouts: 3,
      checkoutConversion: 2 / 3,
      cancellationRate: 1 / 3,
    });
  });

  it("leaves rates empty with nothing to divide by", () => {
    expect(computeKpis(range, [], [])).toMatchObject({
      bookedValue: 0,
      averageBookingValue: null,
      checkoutConversion: null,
      cancellationRate: null,
    });
  });

  it("states changes", () => {
    expect(amountChange(150, 100)).toEqual({ kind: "percent", value: 0.5 });
    expect(amountChange(5, 0)).toEqual({ kind: "new" });
    expect(amountChange(0, 0)).toEqual({ kind: "none" });
    expect(amountChange(null, 10)).toEqual({ kind: "none" });
    expect(rateChange(0.3, 0.25)).toEqual({ kind: "points", value: expect.closeTo(5, 6) });
    expect(rateChange(null, 0.2)).toEqual({ kind: "none" });
  });
});

describe("owed totals", () => {
  it("splits open settlements into owed now, upcoming, and held, with owed now per agency", () => {
    const totals = owedTotals([
      { agencyId: "a", agencyName: "Nile", status: "ELIGIBLE", amountPiasters: 100 },
      { agencyId: "a", agencyName: "Nile", status: "PROCESSING", amountPiasters: 50 },
      { agencyId: "b", agencyName: "Atlas", status: "ELIGIBLE", amountPiasters: 300 },
      { agencyId: "b", agencyName: "Atlas", status: "NOT_ELIGIBLE", amountPiasters: 40 },
      { agencyId: "b", agencyName: "Atlas", status: "HELD", amountPiasters: 7 },
    ]);
    expect(totals.owedNow).toEqual({ amount: 450, count: 3 });
    expect(totals.upcoming).toEqual({ amount: 40, count: 1 });
    expect(totals.held).toEqual({ amount: 7, count: 1 });
    expect(totals.byAgency).toEqual([
      { agencyId: "b", agencyName: "Atlas", amount: 300, count: 1 },
      { agencyId: "a", agencyName: "Nile", amount: 150, count: 2 },
    ]);
  });
});

describe("reads", () => {
  it("pages through every row, 1,000 at a time", async () => {
    const all = Array.from({ length: 2345 }, (_, i) => i);
    const calls: [number, number][] = [];
    const rows = await readAll("test", async (from, to) => {
      calls.push([from, to]);
      return { data: all.slice(from, to + 1), error: null };
    });
    expect(rows).toEqual(all);
    expect(calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("throws with only the error code", async () => {
    await expect(
      readAll("test", async () => ({ data: null, error: { code: "42501" } })),
    ).rejects.toThrow("test failed (42501).");
  });

  it("widens a Cairo date span to cover both clock offsets", () => {
    expect(instantWindow("2026-12-01", "2026-12-31")).toEqual({
      start: "2026-11-30T00:00:00Z",
      end: "2027-01-02T00:00:00Z",
    });
  });
});

describe("month CSV", () => {
  it("writes months, EGP amounts, and counts only", async () => {
    const { monthCsv } = await import("./queries");
    expect(
      monthCsv([
        {
          month: "2026-12-01",
          bookedValue: 450_000,
          refunded: 0,
          commissionKept: 30_000,
          takeRate: 30_000 / 450_000,
          confirmedBookings: 2,
          travellers: 3,
        },
        {
          month: "2027-01-01",
          bookedValue: 0,
          refunded: 0,
          commissionKept: 0,
          takeRate: null,
          confirmedBookings: 0,
          travellers: 0,
        },
      ]),
    ).toBe(
      "month,booked_value_egp,refunded_egp,commission_kept_egp,take_rate,bookings,travellers\r\n" +
        "2026-12,4500.00,0.00,300.00,0.0667,2,3\r\n" +
        "2027-01,0.00,0.00,0.00,,0,0\r\n",
    );
  });
});

describe("customerCounts", () => {
  const client = (result: { data: unknown; error: { code?: string } | null }) =>
    ({ schema: () => ({ rpc: async () => result }) }) as unknown as Parameters<
      typeof customerCounts
    >[0];

  it("reads the three counts", async () => {
    const row = { signed_up: 2, paid: 1, paid_without_account: 0 };
    await expect(customerCounts(client({ data: [row], error: null }))).resolves.toEqual({
      signedUp: 2,
      paid: 1,
      paidWithoutAccount: 0,
    });
  });

  it("never shows a zero it didn't read: an error or a missing row throws", async () => {
    await expect(customerCounts(client({ data: null, error: { code: "42501" } }))).rejects.toThrow(
      "customerCounts failed (42501).",
    );
    await expect(customerCounts(client({ data: [], error: null }))).rejects.toThrow(
      "customerCounts failed (no_row).",
    );
  });
});
