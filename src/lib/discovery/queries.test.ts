import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0005 AC-3 and the 06a review: a failed next dates call must not take the front door down.
// The cards render without a date line (never "No dates available yet", rule 2) and an alert fires.

const TRIP = "c0000000-0000-4000-8000-000000000001";

let rpcResult: { data: unknown; error: { code?: string } | null } = { data: [], error: null };
const rpc = vi.fn<(name: string, args: unknown) => Promise<typeof rpcResult>>(
  async () => rpcResult,
);
const raiseAlert = vi.fn();

vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({ schema: () => ({ rpc }) }),
}));
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));

const { loadCardDepartures, loadNextDepartures, loadPriceRanges } = await import("./queries");
const { createPublicClient } = await import("@/lib/supabase/public");

beforeEach(() => {
  rpcResult = { data: [], error: null };
  rpc.mockClear();
  raiseAlert.mockClear();
});

describe("loadCardDepartures", () => {
  it("returns the dates by trip id when the call works", async () => {
    rpcResult = {
      data: [
        {
          trip_id: TRIP,
          has_open_dates: true,
          departure_id: "dep-1",
          departs_at: "2026-10-20T08:00:00+00:00",
          available_seats: 4,
        },
      ],
      error: null,
    };
    const dates = await loadCardDepartures([TRIP]);
    expect(dates?.get(TRIP)).toEqual({
      tripId: TRIP,
      hasOpenDates: true,
      departureId: "dep-1",
      departsAt: "2026-10-20T08:00:00+00:00",
      availableSeats: 4,
    });
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("returns null and alerts when the call fails, so the page still renders", async () => {
    rpcResult = { data: null, error: { code: "57014" } };
    await expect(loadCardDepartures([TRIP])).resolves.toBeNull();
    expect(raiseAlert).toHaveBeenCalledTimes(1);
    expect(raiseAlert.mock.calls[0]?.[0]).toMatch(/next dates call failed/);
  });

  it("asks for nothing when there are no trips", async () => {
    await expect(loadCardDepartures([])).resolves.toEqual(new Map());
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("loadNextDepartures", () => {
  it("still throws, so callers that need the dates see the failure", async () => {
    rpcResult = { data: null, error: { code: "57014" } };
    await expect(loadNextDepartures([TRIP])).rejects.toThrow(/loadNextDepartures failed/);
  });

  it("sends at most 48 ids per call", async () => {
    const ids = Array.from({ length: 100 }, (_, index) => `t${index}`);
    await loadNextDepartures(ids);
    expect(rpc).toHaveBeenCalledTimes(3);
    const sizes = rpc.mock.calls.map(
      ([, args]) => (args as { p_trip_ids: string[] }).p_trip_ids.length,
    );
    expect(sizes).toEqual([48, 48, 4]);
  });
});

describe("loadPriceRanges (spec 0024)", () => {
  it("falls back to trip prices while the function is not on the database yet", async () => {
    rpcResult = { data: null, error: { code: "PGRST202" } };
    await expect(loadPriceRanges(createPublicClient())).resolves.toEqual(new Map());
    expect(raiseAlert).toHaveBeenCalledTimes(1);
  });

  it("throws on any other failure", async () => {
    rpcResult = { data: null, error: { code: "57014" } };
    await expect(loadPriceRanges(createPublicClient())).rejects.toThrow(/loadPriceRanges failed/);
  });

  it("returns each trip's open range", async () => {
    rpcResult = {
      data: [{ trip_id: TRIP, min_adult_piasters: 120000, max_adult_piasters: 150000 }],
      error: null,
    };
    expect((await loadPriceRanges(createPublicClient())).get(TRIP)).toEqual({
      min: 120000,
      max: 150000,
    });
  });
});
