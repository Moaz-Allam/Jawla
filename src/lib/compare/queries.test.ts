import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0008 AC-4, AC-5: the trips come back in the address order with the invisible slugs listed;
// a failed dates call fails only its own trip and raises an alert.

let rows: unknown[] = [];
let queryError: { code: string } | null = null;
const inFilter = vi.fn();
const departures = vi.fn();
const alert = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({
    from: () => ({
      select: () => ({
        in: async (column: string, values: string[]) => {
          inFilter(column, values);
          return { data: queryError ? null : rows, error: queryError };
        },
      }),
    }),
  }),
}));
vi.mock("@/lib/departures/queries", () => ({
  publicTripDepartures: (id: string) => departures(id),
}));
vi.mock("@/lib/observability/alerts", () => ({
  raiseAlert: (...args: unknown[]) => alert(...args),
}));

const { loadCompareDates, loadComparedTrips } = await import("./queries");

beforeEach(() => {
  rows = [];
  queryError = null;
  inFilter.mockClear();
  departures.mockReset();
  alert.mockClear();
});

describe("loadComparedTrips", () => {
  it("keeps the address order and lists the slugs nobody can see", async () => {
    rows = [
      { id: "2", slug: "siwa", duration_hours: "6.5" },
      { id: "1", slug: "reef", duration_hours: null },
    ];
    const result = await loadComparedTrips(["reef", "hidden", "siwa"]);
    expect(inFilter).toHaveBeenCalledWith("slug", ["reef", "hidden", "siwa"]);
    expect(result.trips.map((trip) => trip.slug)).toEqual(["reef", "siwa"]);
    expect(result.trips[1]!.duration_hours).toBe(6.5);
    expect(result.dropped).toEqual(["hidden"]);
  });

  it("asks nothing for no slugs and throws on a database error", async () => {
    await expect(loadComparedTrips([])).resolves.toEqual({ trips: [], dropped: [] });
    expect(inFilter).not.toHaveBeenCalled();
    queryError = { code: "57014" };
    await expect(loadComparedTrips(["reef"])).rejects.toThrow("57014");
  });
});

describe("loadCompareDates", () => {
  it("fails only the trip whose call failed, with an alert", async () => {
    departures.mockImplementation(async (id: string) => {
      if (id === "2") throw new Error("timeout");
      return [{ id: "d", departsAt: "2026-12-01T05:00:00Z", available: 4 }];
    });
    const result = await loadCompareDates([{ id: "1" }, { id: "2" }] as never);
    expect(result).toEqual([
      { failed: false, rows: [{ id: "d", departsAt: "2026-12-01T05:00:00Z", available: 4 }] },
      { failed: true },
    ]);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]![1]).toMatchObject({ tripId: "2" });
  });
});
