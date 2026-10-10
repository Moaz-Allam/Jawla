import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";
import { checkoutToken } from "./tokens";

// Spec 0004 AC-11 to AC-16: the tourist checkout actions. Turnstile runs before anything touches the
// database; the rate limit before the hold; every action on an existing booking needs the checkout
// cookie; refusals carry the numbers their messages need.

const verifyTurnstile = vi.fn(async () => true);
vi.mock("./turnstile", () => ({ verifyTurnstile }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const cookieJar = new Map<string, string>();
const setCookie = vi.fn((name: string, value: string) => cookieJar.set(name, value));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    set: setCookie,
  }),
}));

type RpcAnswer = {
  data?: unknown;
  error?: { code: string; message: string; details?: string } | null;
};
const rpcAnswers: Record<string, RpcAnswer> = {};
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const rpc = vi.fn(async (name: string, _args: Record<string, unknown>) => ({
  data: rpcAnswers[name]?.data ?? null,
  error: rpcAnswers[name]?.error ?? null,
}));
let bookingRow: Record<string, unknown> | null = null;
const createAdminClient = vi.fn(() => ({
  schema: () => ({ rpc }),
  from: () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: bookingRow, error: null }),
    };
    return query;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));

const { startCheckout, saveCheckoutDetails, cancelReservation } = await import("./actions");

const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const REFERENCE = "BK-7KQ2MX";
const reserve = {
  departureId: "f0000000-0000-4000-8000-000000000011",
  adults: 2,
  children: 1,
  turnstileToken: "token",
  locale: "ar" as const,
  analyticsId: "ph-anon-1",
};

function booking(): Record<string, unknown> {
  return {
    id: BOOKING_ID,
    reference: REFERENCE,
    status: "CHECKOUT_HOLD",
    hold_expires_at: new Date(Date.now() + 600_000).toISOString(),
    adults: 1,
    children: 1,
    adult_price_piasters: 150000,
    child_price_piasters: 90000,
    total_piasters: 240000,
    departs_at: "2026-10-20T05:00:00+00:00",
    mandatory_fees: [],
    free_cancellation_hours: 24,
    locale: "en",
    token_version: 1,
    trip_id: "c0000000-0000-4000-8000-000000000001",
    departure_id: reserve.departureId,
    lead_email: null,
    lead_phone: null,
    lead_nationality: null,
    trip: { title: "Trip", slug: "trip", child_max_age: 11 },
    agency: { name: "Agency" },
    travelers: [],
  };
}

const details = {
  reference: REFERENCE,
  email: "Mona@Example.com",
  phone: "+20 100 123 4567",
  nationality: "EG",
  travelers: [
    { fullName: "Mona Adel", type: "adult" as const },
    { fullName: "Yusuf", type: "child" as const },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  cookieJar.clear();
  for (const key of Object.keys(rpcAnswers)) delete rpcAnswers[key];
  verifyTurnstile.mockResolvedValue(true);
  bookingRow = booking();
});

describe("startCheckout", () => {
  it("refuses a failed bot check before touching the database (AC-11)", async () => {
    verifyTurnstile.mockResolvedValue(false);
    expect(await startCheckout(reserve)).toEqual({ ok: false, code: "bot_check_failed" });
    expect(createAdminClient).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  it("refuses bad input before the bot check", async () => {
    expect(await startCheckout({ ...reserve, adults: 0 })).toEqual({
      ok: false,
      code: "invalid_travelers",
    });
    expect(verifyTurnstile).not.toHaveBeenCalled();
  });

  it("passes the raw address to Turnstile and stores only a hash", async () => {
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.checkout_create_hold = {
      data: [
        {
          booking_id: BOOKING_ID,
          booking_reference: REFERENCE,
          expires_at: "2026-10-10T10:10:00Z",
        },
      ],
    };
    await startCheckout(reserve);
    expect(verifyTurnstile).toHaveBeenCalledWith({ token: "token", remoteIp: "203.0.113.7" });
    const [limitName, limitArgs] = rpc.mock.calls[0] ?? [];
    const [holdName, holdArgs] = rpc.mock.calls[1] ?? [];
    expect(limitName).toBe("consume_rate_limit");
    expect(limitArgs).toMatchObject({ p_max: 5, p_window_seconds: 600 });
    expect(String(limitArgs?.p_key)).toMatch(/^hold:[0-9a-f]{64}$/);
    expect(holdName).toBe("checkout_create_hold");
    expect(holdArgs?.p_client_hash).toBe(String(limitArgs?.p_key).slice(5));
    expect(JSON.stringify(rpc.mock.calls)).not.toContain("203.0.113.7");
  });

  it("stops at the attempts limit with the minutes to wait (AC-12)", async () => {
    rpcAnswers.consume_rate_limit = { data: 245 };
    expect(await startCheckout(reserve)).toEqual({
      ok: false,
      code: "rate_limited",
      detail: { minutes: 5 },
    });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("returns the database refusal with its numbers (AC-13)", async () => {
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.checkout_create_hold = {
      error: { code: "P0001", message: "seats_unavailable", details: '{"available" : 2}' },
    };
    expect(await startCheckout(reserve)).toEqual({
      ok: false,
      code: "seats_unavailable",
      detail: { available: 2 },
    });
    expect(setCookie).not.toHaveBeenCalled();
  });

  it("passes the settings from platform.ts, never from the browser (rules 2 and 6)", async () => {
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.checkout_create_hold = {
      data: [
        {
          booking_id: BOOKING_ID,
          booking_reference: REFERENCE,
          expires_at: "2026-10-10T10:10:00Z",
        },
      ],
    };
    await startCheckout(reserve);
    expect(rpc.mock.calls[1]?.[1]).toEqual({
      p_departure_id: reserve.departureId,
      p_adults: 2,
      p_children: 1,
      p_client_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      p_locale: "ar",
      p_hold_minutes: platform.holdTtlMinutes,
      p_cutoff_hours: platform.bookingCutoffHours,
      p_max_travelers: platform.maxTravelersPerBooking,
      p_max_active_holds: platform.holdRateLimit.maxActive,
      p_commission_bps: platform.commissionBps,
      p_free_cancellation_hours: platform.freeCancellationHoursBeforeDeparture,
      p_analytics_id: "ph-anon-1",
    });
  });

  it("sets the httpOnly checkout cookie and returns the reference (AC-14)", async () => {
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.checkout_create_hold = {
      data: [
        {
          booking_id: BOOKING_ID,
          booking_reference: REFERENCE,
          expires_at: "2026-10-10T10:10:00Z",
        },
      ],
    };
    expect(await startCheckout(reserve)).toEqual({
      ok: true,
      data: { reference: REFERENCE, holdExpiresAt: "2026-10-10T10:10:00Z" },
    });
    expect(setCookie).toHaveBeenCalledWith(
      `jawla_ck_${REFERENCE}`,
      checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }),
      { httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: 86400 },
    );
  });
});

describe("saveCheckoutDetails", () => {
  it("is not found without the checkout cookie, and touches nothing (AC-14)", async () => {
    expect(await saveCheckoutDetails(details)).toEqual({ ok: false, code: "not_found" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("is not found with another booking's token", async () => {
    cookieJar.set(
      `jawla_ck_${REFERENCE}`,
      checkoutToken({ id: "b0000000-0000-4000-8000-000000000002", tokenVersion: 1 }),
    );
    expect(await saveCheckoutDetails(details)).toEqual({ ok: false, code: "not_found" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns every wrong field at once", async () => {
    cookieJar.set(`jawla_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    const result = await saveCheckoutDetails({ ...details, phone: "0100", nationality: "" });
    expect(result).toMatchObject({
      ok: false,
      fields: { phone: "invalid_phone", nationality: "invalid_nationality" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("saves normalized details through the database function", async () => {
    cookieJar.set(`jawla_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    expect(await saveCheckoutDetails(details)).toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenCalledWith("checkout_save_details", {
      p_booking_id: BOOKING_ID,
      p_email: "mona@example.com",
      p_phone: "+201001234567",
      p_nationality: "EG",
      p_travelers: [
        { full_name: "Mona Adel", type: "adult" },
        { full_name: "Yusuf", type: "child" },
      ],
    });
  });

  it("passes on the database's hold_expired refusal (AC-15)", async () => {
    cookieJar.set(`jawla_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    rpcAnswers.checkout_save_details = { error: { code: "P0001", message: "hold_expired" } };
    expect(await saveCheckoutDetails(details)).toEqual({
      ok: false,
      code: "hold_expired",
      detail: {},
    });
  });
});

describe("cancelReservation", () => {
  it("does nothing without the cookie (AC-16)", async () => {
    expect(await cancelReservation({ reference: REFERENCE })).toEqual({
      ok: true,
      data: undefined,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("ends the hold with the cookie", async () => {
    cookieJar.set(`jawla_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    rpcAnswers.checkout_cancel_hold = { data: true };
    expect(await cancelReservation({ reference: REFERENCE })).toEqual({
      ok: true,
      data: undefined,
    });
    expect(rpc).toHaveBeenCalledWith("checkout_cancel_hold", { p_booking_id: BOOKING_ID });
  });
});
