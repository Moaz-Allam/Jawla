import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0033 AC-1 to AC-6, AC-25: the customer's actions need a tourist session, never take an id from
// the form, call the database only with checked answers, and pass its refusals on; the agency's and the
// admin's run after their guard, under their own session.

let session: { status: string; email?: string | null } = { status: "tourist", email: "a@b.co" };
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
let updateResult: { data: unknown; error: unknown } = {
  data: [{ custom_trips: "on" }],
  error: null,
};
let guard: { ok: true } | { ok: false; code: string } = { ok: true };
const rpc = vi.fn(async (...args: unknown[]) => (void args, rpcResult));
const update = vi.fn(
  (...args: unknown[]) => (void args, { eq: () => ({ select: async () => updateResult }) }),
);
const supabase = { schema: () => ({ rpc }), from: () => ({ update }) };
const redirect = vi.fn((path: string) => {
  throw new Error(`redirect ${path}`);
});
const removeCustomOfferFiles = vi.fn();
const endCheckout = vi.fn(async (id: string): Promise<string> => (void id, "ended"));
const after = vi.fn((work: () => void) => work());
const error = vi.fn();
const info = vi.fn();
const requireStaff = vi.fn(
  async (need: { role: string }) => (void need, guard.ok ? { ok: true, supabase } : guard),
);

vi.mock("@/lib/tourists/queries", () => ({ getTouristSession: async () => session }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => supabase }));
vi.mock("@/lib/auth/session", () => ({
  requireStaff,
  requireAdmin: () => requireStaff({ role: "admin" }),
}));
vi.mock("@/lib/bookings/checkout-end", () => ({ endCheckout }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/server", () => ({ after }));
vi.mock("@/lib/media/server", () => ({ removeCustomOfferFiles }));
const emailRequest = vi.fn(async (id: string) => (void id, 1));
vi.mock("./emails", () => ({ emailRequest }));
const captureServerEvent = vi.fn(async (...args: unknown[]) => void args);
vi.mock("@/lib/observability/server-analytics", () => ({ captureServerEvent }));
const revalidatePublicPages = vi.fn();
vi.mock("@/lib/cache/public-pages", () => ({ revalidatePublicPages }));
vi.mock("@/lib/observability/logger", () => ({ logger: { info, error, warn: vi.fn() } }));

const { cancelCustomRequest, extendCustomRequest, sendCustomRequest } = await import("./actions");
const { saveMyPlaces } = await import("./agency-actions");
const { removeCustomOffer, removeCustomRequest, setCustomTrips } = await import("./admin-actions");

const PLACE = "d0000000-0000-4000-8000-000000000001";

function form(change: Record<string, string | string[]> = {}) {
  const data = new FormData();
  const fields = {
    tripDate: "2027-02-01",
    flexible: "on",
    city: "cairo",
    nights: "2",
    place: [PLACE],
    groupType: "family",
    adults: "2",
    childAge: ["4"],
    activity: ["snorkel"],
    ownActivity: ["Birthday dinner"],
    stay: "",
    budget: "300",
    budgetCurrency: "USD",
    locale: "ar",
    ...change,
  };
  for (const [name, value] of Object.entries(fields))
    for (const one of [value].flat()) data.append(name, one);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  session = { status: "tourist", email: "a@b.co" };
  rpcResult = { data: [{ request_id: "r1", agency_count: 2 }], error: null };
  updateResult = { data: [{ custom_trips: "on" }], error: null };
  guard = { ok: true };
});

describe("sending a request", () => {
  it("sends the checked answers and opens Custom trips in the page's language", async () => {
    await expect(sendCustomRequest(null, form())).rejects.toThrow("redirect /ar/custom-trips");
    expect(rpc).toHaveBeenCalledWith("create_custom_request", {
      p_trip_date: "2027-02-01",
      p_flexible: true,
      p_city: "cairo",
      p_nights: 2,
      p_group_type: "family",
      p_adults: 2,
      p_child_ages: [4],
      p_activities: ["snorkel"],
      p_own_activities: ["Birthday dinner"],
      p_stay: null,
      p_budget_amount: 300,
      p_budget_currency: "USD",
      p_destination_ids: [PLACE],
      p_locale: "ar",
    });
    expect(JSON.stringify(info.mock.calls)).not.toContain("Birthday");
  });

  it("emails the agencies and counts the request, with nothing that was typed (AC-22)", async () => {
    await expect(sendCustomRequest(null, form())).rejects.toThrow("redirect");
    expect(emailRequest.mock.calls).toEqual([["r1"]]);
    const [event, , properties] = captureServerEvent.mock.calls[0]!;
    expect(event).toBe("custom_request_sent");
    expect(properties).toEqual({
      ...{ agencies: 2, adults: 2, children: 1, nights: 2, places: 1 },
      ...{ activities: 1, own_activities: 1, locale: "ar" },
    });
    expect(JSON.stringify(captureServerEvent.mock.calls)).not.toMatch(/Birthday|a@b\.co|r1/);
  });

  it("leaves the currency out without a budget", async () => {
    await expect(sendCustomRequest(null, form({ budget: "" }))).rejects.toThrow("redirect");
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_budget_amount: null, p_budget_currency: null });
  });

  it("names every wrong answer and asks the database nothing", async () => {
    expect(await sendCustomRequest(null, form({ city: "", nights: "" }))).toEqual({
      ok: false,
      code: "check_fields",
      fields: { city: "city_needed", nights: "nights_needed" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    [
      { message: "request_open", code: "P0001" },
      { ok: false, code: "request_open" },
    ],
    [
      { message: "date_out_of_range", code: "P0001" },
      { ok: false, code: "check_fields", fields: { tripDate: "date_out_of_range" } },
    ],
    [
      { message: "boom", code: "XX000" },
      { ok: false, code: "unavailable" },
    ],
  ])("answers the refusal %o", async (refused, expected) => {
    rpcResult = { data: null, error: refused };
    expect(await sendCustomRequest(null, form())).toEqual(expected);
    expect(emailRequest).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});

it.each([{ status: "anonymous" }, { status: "other" }, { status: "tourist", email: null }])(
  "does nothing for %o",
  async (who) => {
    session = who;
    const refused = { ok: false, code: "not_allowed" };
    expect(await sendCustomRequest(null, form())).toEqual(refused);
    expect(await cancelCustomRequest(null, form({ requestId: PLACE }))).toEqual(refused);
    expect(await extendCustomRequest(null, form({ requestId: PLACE }))).toEqual(refused);
    expect(rpc).not.toHaveBeenCalled();
  },
);

it("cancels and extends the caller's own request, only as the page showed it", async () => {
  expect(await cancelCustomRequest(null, form({ requestId: PLACE }))).toEqual({ ok: true });
  expect(await extendCustomRequest(null, form({ requestId: PLACE }))).toEqual({ ok: true });
  expect(rpc.mock.calls).toEqual([
    ["cancel_my_custom_request", { p_request_id: PLACE }],
    ["extend_my_custom_request", { p_request_id: PLACE }],
  ]);
  rpc.mockClear();
  expect(await cancelCustomRequest(null, form())).toEqual({ ok: false, code: "not_found" });
  expect(rpc).not.toHaveBeenCalled();
});

describe("cancelling while its offer is in checkout (AC-5)", () => {
  const open = {
    data: null,
    error: {
      code: "P0001",
      message: "payment_open",
      details: '{"booking_id": "b1", "reference": "BK-7KQ2MX"}',
    },
  };

  it("ends that checkout first, then cancels", async () => {
    endCheckout.mockClear();
    rpc.mockResolvedValueOnce(open);
    expect(await cancelCustomRequest(null, form({ requestId: PLACE }))).toEqual({ ok: true });
    expect(endCheckout.mock.calls).toEqual([["b1"]]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("opens the booking when the money had already arrived, and cancels nothing", async () => {
    rpc.mockResolvedValueOnce(open);
    endCheckout.mockResolvedValueOnce("paid");
    await expect(cancelCustomRequest(null, form({ requestId: PLACE }))).rejects.toThrow(
      "redirect /ar/bookings/BK-7KQ2MX",
    );
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("changes nothing while the payment provider cannot be asked", async () => {
    rpc.mockResolvedValueOnce(open);
    endCheckout.mockResolvedValueOnce("unavailable");
    expect(await cancelCustomRequest(null, form({ requestId: PLACE }))).toMatchObject({
      ok: false,
      code: "payment_open",
    });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe("sending while the last request, past its time, has an unsettled payment", () => {
  const open = {
    data: null,
    error: {
      code: "P0001",
      message: "payment_open",
      details: '{"booking_id": "b1", "reference": "BK-7KQ2MX"}',
    },
  };

  it("settles that payment, then sends", async () => {
    rpc.mockResolvedValueOnce(open);
    await expect(sendCustomRequest(null, form())).rejects.toThrow("redirect /ar/custom-trips");
    expect(endCheckout.mock.calls).toEqual([["b1"]]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("opens the booking when it was paid, and sends nothing while nobody can tell", async () => {
    rpc.mockResolvedValueOnce(open);
    endCheckout.mockResolvedValueOnce("paid");
    await expect(sendCustomRequest(null, form())).rejects.toThrow(
      "redirect /ar/bookings/BK-7KQ2MX",
    );
    rpc.mockResolvedValueOnce(open);
    endCheckout.mockResolvedValueOnce("unavailable");
    expect(await sendCustomRequest(null, form())).toEqual({ ok: false, code: "payment_open" });
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe("the agency's places", () => {
  it("saves the whole list for an agency login", async () => {
    expect(await saveMyPlaces(null, form())).toMatchObject({ ok: true });
    expect(requireStaff).toHaveBeenCalledWith({ role: "agency" });
    expect(rpc).toHaveBeenCalledWith("save_my_agency_places", { p_destination_ids: [PLACE] });
  });

  it("refuses a bad id and passes refusals on", async () => {
    expect(await saveMyPlaces(null, form({ place: ["x"] }))).toEqual({
      ok: false,
      code: "invalid_input",
    });
    expect(rpc).not.toHaveBeenCalled();
    rpcResult = { data: null, error: { code: "P0001", message: "feature_off" } };
    expect(await saveMyPlaces(null, form())).toEqual({ ok: false, code: "feature_off" });
  });
});

describe("the switch", () => {
  it("saves the mode and the test agency for an admin", async () => {
    expect(await setCustomTrips(null, form({ mode: "test", testAgencyId: PLACE }))).toMatchObject({
      ok: true,
    });
    expect(requireStaff).toHaveBeenCalledWith({ role: "admin" });
    expect(update).toHaveBeenCalledWith({
      custom_trips: "test",
      custom_trips_test_agency_id: PLACE,
    });
    // The ways in from home and the trips list follow the switch at once.
    expect(revalidatePublicPages).toHaveBeenCalledTimes(1);
  });

  it("writes nothing without the guard, or for a test without an agency", async () => {
    expect(await setCustomTrips(null, form({ mode: "test", testAgencyId: "" }))).toEqual({
      ok: false,
      code: "custom_trips_agency_needed",
    });
    guard = { ok: false, code: "forbidden" };
    expect(await setCustomTrips(null, form({ mode: "on", testAgencyId: "" }))).toEqual(guard);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("an admin removes something (AC-24)", () => {
  const removal = () => {
    const data = new FormData();
    data.set("id", PLACE);
    data.set("reason", "  Not a trip  ");
    return data;
  };
  const open = {
    data: null,
    error: {
      code: "P0001",
      message: "payment_open",
      details: '{"booking_id": "b1", "reference": "BK-7KQ2MX"}',
    },
  };

  it.each([
    [removeCustomRequest, "admin_remove_custom_request"],
    [removeCustomOffer, "admin_remove_custom_offer"],
  ])("with a reason, then clears the files", async (remove, name) => {
    expect(await remove(null, removal())).toMatchObject({ ok: true });
    expect(requireStaff).toHaveBeenCalledWith({ role: "admin" });
    expect(rpc.mock.calls).toEqual([[name, { p_id: PLACE, p_reason: "Not a trip" }]]);
    expect(removeCustomOfferFiles).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(info.mock.calls)).not.toContain("Not a trip");
  });

  it("asks for a reason, and does nothing without the guard", async () => {
    const empty = removal();
    empty.set("reason", "   ");
    expect(await removeCustomRequest(null, empty)).toEqual({ ok: false, code: "invalid_reason" });
    guard = { ok: false, code: "forbidden" };
    expect(await removeCustomRequest(null, removal())).toEqual(guard);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("ends an open checkout first, and never removes what was just paid", async () => {
    rpc.mockResolvedValueOnce(open);
    expect(await removeCustomOffer(null, removal())).toMatchObject({ ok: true });
    expect(endCheckout.mock.calls).toEqual([["b1"]]);
    expect(rpc).toHaveBeenCalledTimes(2);

    for (const [ended, code] of [
      ["paid", "custom_trip_just_paid"],
      ["unavailable", "payment_open"],
    ] as const) {
      rpc.mockClear();
      removeCustomOfferFiles.mockClear();
      rpc.mockResolvedValueOnce(open);
      endCheckout.mockResolvedValueOnce(ended);
      expect(await removeCustomRequest(null, removal())).toEqual({ ok: false, code });
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(removeCustomOfferFiles).not.toHaveBeenCalled();
    }
  });

  it("passes the database's refusals on", async () => {
    rpcResult = { data: null, error: { code: "P0001", message: "request_closed" } };
    expect(await removeCustomRequest(null, removal())).toEqual({
      ok: false,
      code: "request_closed",
    });
  });
});
