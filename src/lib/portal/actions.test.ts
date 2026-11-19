import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0007 AC-6, AC-7: the seat action passes the database's refusals through with their numbers,
// turns anything else into "unexpected" after an alert without departure or tourist data, and never
// calls the database with input Zod refused.

const DEPARTURE = "f0000000-0000-4000-8000-000000000701";

let rpcResult: { data: unknown; error: unknown } = { data: [], error: null };
const rpc = vi.fn(async () => rpcResult);
const alert = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireStaff: async () => ({
    ok: true,
    staff: { userId: "u1" },
    supabase: { schema: () => ({ rpc }) },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/alerts", () => ({
  raiseAlert: (...args: unknown[]) => alert(...args),
}));

const { setDepartureSeats } = await import("./actions");

beforeEach(() => {
  rpc.mockClear();
  alert.mockClear();
  rpcResult = { data: [], error: null };
});

describe("setDepartureSeats", () => {
  it("returns the fresh counts", async () => {
    rpcResult = { data: [{ allocated: 15, confirmed: 2, held: 1, available: 12 }], error: null };
    await expect(setDepartureSeats({ departureId: DEPARTURE, seats: 15 })).resolves.toEqual({
      ok: true,
      data: { allocated: 15, confirmed: 2, held: 1, available: 12 },
    });
    expect(rpc).toHaveBeenCalledWith("agency_set_departure_seats", {
      p_departure_id: DEPARTURE,
      p_seats: 15,
    });
  });

  it("passes the floor refusal through with the numbers read under the lock (brief test 5)", async () => {
    rpcResult = {
      data: null,
      error: {
        code: "P0001",
        message: "allocation_below_floor",
        details: '{"floor" : 3, "confirmed" : 2, "held" : 1}',
      },
    };
    await expect(setDepartureSeats({ departureId: DEPARTURE, seats: 2 })).resolves.toEqual({
      ok: false,
      code: "allocation_below_floor",
      detail: { floor: 3, confirmed: 2, held: 1 },
    });
    expect(alert).not.toHaveBeenCalled();
  });

  it.each(["not_found", "departure_cancelled", "departure_departed", "invalid_seats"])(
    "passes %s through",
    async (code) => {
      rpcResult = { data: null, error: { code: "P0001", message: code, details: null } };
      const result = await setDepartureSeats({ departureId: DEPARTURE, seats: 4 });
      expect(result).toMatchObject({ ok: false, code });
    },
  );

  it("refuses bad input before the database", async () => {
    await expect(setDepartureSeats({ departureId: DEPARTURE, seats: 1.5 })).resolves.toEqual({
      ok: false,
      code: "invalid_seats",
    });
    await expect(setDepartureSeats({ departureId: "x", seats: 4 })).resolves.toEqual({
      ok: false,
      code: "not_found",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("turns anything else into unexpected, with an alert that names no departure", async () => {
    rpcResult = {
      data: null,
      error: { code: "57014", message: "canceling statement", details: null },
    };
    await expect(setDepartureSeats({ departureId: DEPARTURE, seats: 4 })).resolves.toEqual({
      ok: false,
      code: "unexpected",
    });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(alert.mock.calls[0])).not.toContain(DEPARTURE);
  });
});
