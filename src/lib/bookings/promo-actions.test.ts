import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";
import { checkoutToken } from "./tokens";

// Spec 0032 AC-2, AC-3, AC-10: applying and removing a promo code at checkout. The checkout cookie
// comes first; code checks are limited per address, wrong codes per booking; the browser never sends
// an amount; refusals come back with their codes.

vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const captureServerEvent = vi.fn(async () => undefined);
vi.mock("@/lib/observability/server-analytics", () => ({ captureServerEvent }));

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));

type RpcAnswer = { data?: unknown; error?: { code: string; message: string } | null };
const rpcAnswers: Record<string, RpcAnswer> = {};
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const rpc = vi.fn(async (name: string, _args: Record<string, unknown>) => ({
  data: rpcAnswers[name]?.data ?? null,
  error: rpcAnswers[name]?.error ?? null,
}));
const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const REFERENCE = "BK-7KQ2MX";
const bookingRow = {
  id: BOOKING_ID,
  reference: REFERENCE,
  status: "CHECKOUT_HOLD",
  hold_expires_at: new Date(Date.now() + 600_000).toISOString(),
  adults: 3,
  children: 0,
  adult_price_piasters: 145000,
  child_price_piasters: 145000,
  total_piasters: 435000,
  promo_code: null,
  promo_percent: null,
  discount_piasters: 0,
  promo: null,
  departs_at: "2026-10-20T05:00:00+00:00",
  mandatory_fees: [],
  free_cancellation_hours: 24,
  locale: "en",
  token_version: 1,
  analytics_id: null,
  trip_id: "c1",
  departure_id: "d1",
  lead_email: null,
  lead_phone: null,
  lead_nationality: null,
  trip: { title: "Trip", slug: "trip", child_max_age: null },
  agency: { name: "Agency" },
  travelers: [],
  payments: [],
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: () => ({ rpc }),
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: bookingRow, error: null }),
      };
      return query;
    },
  }),
}));

const { applyPromoCode, removePromoCode } = await import("./promo-actions");

const withCookie = () =>
  cookieJar.set(`leal_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));

describe("applyPromoCode (spec 0032)", () => {
  beforeEach(() => {
    cookieJar.clear();
    rpc.mockClear();
    captureServerEvent.mockClear();
    for (const key of Object.keys(rpcAnswers)) delete rpcAnswers[key];
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.rate_limit_retry_after = { data: 0 };
  });

  it("is not found without the checkout cookie, and checks nothing", async () => {
    expect(await applyPromoCode({ reference: REFERENCE, code: "LAUNCH15" })).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("applies a code with only its text, after the address limit", async () => {
    withCookie();
    rpcAnswers.checkout_apply_promo = {
      data: [
        {
          promo_code: "LAUNCH15",
          promo_percent: 15,
          discount_piasters: 65200,
          total_piasters: 369800,
        },
      ],
    };
    expect(await applyPromoCode({ reference: REFERENCE, code: " launch15 " })).toEqual({
      ok: true,
      data: { code: "LAUNCH15" },
    });
    const names = rpc.mock.calls.map(([name]) => name);
    expect(names).toEqual(["consume_rate_limit", "rate_limit_retry_after", "checkout_apply_promo"]);
    expect(rpc.mock.calls[0]?.[1]).toMatchObject({
      p_max: platform.promoRateLimit.address.attempts,
      p_window_seconds: platform.promoRateLimit.address.windowMinutes * 60,
    });
    expect(String(rpc.mock.calls[0]?.[1]?.p_key)).toMatch(/^promo:[0-9a-f]{64}$/);
    expect(rpc.mock.calls[2]?.[1]).toEqual({ p_booking_id: BOOKING_ID, p_code: "LAUNCH15" });
    expect(captureServerEvent).toHaveBeenCalledWith(
      "promo_applied",
      { analyticsId: null, bookingId: BOOKING_ID },
      { percent: 15 },
    );
  });

  it("counts a wrong code against the booking and says it can't be used", async () => {
    withCookie();
    rpcAnswers.checkout_apply_promo = { error: { code: "P0001", message: "promo_invalid" } };
    expect(await applyPromoCode({ reference: REFERENCE, code: "GUESS1" })).toMatchObject({
      ok: false,
      code: "promo_invalid",
    });
    const counted = rpc.mock.calls.filter(([name]) => name === "consume_rate_limit");
    expect(counted.map(([, args]) => args.p_key)).toContain(`promo-wrong:${BOOKING_ID}`);
  });

  it("passes on a known refusal without counting it as a guess", async () => {
    withCookie();
    rpcAnswers.checkout_apply_promo = { error: { code: "P0001", message: "promo_ended" } };
    expect(await applyPromoCode({ reference: REFERENCE, code: "OVER10" })).toMatchObject({
      ok: false,
      code: "promo_ended",
    });
    const counted = rpc.mock.calls.filter(([name]) => name === "consume_rate_limit");
    expect(counted).toHaveLength(1);
  });

  it("stops after too many checks from one address", async () => {
    withCookie();
    rpcAnswers.consume_rate_limit = { data: 300 };
    expect(await applyPromoCode({ reference: REFERENCE, code: "LAUNCH15" })).toEqual({
      ok: false,
      code: "rate_limited",
      detail: { minutes: 5 },
    });
    expect(rpc.mock.calls.map(([name]) => name)).not.toContain("checkout_apply_promo");
  });

  it("stops a booking after too many wrong codes", async () => {
    withCookie();
    rpcAnswers.rate_limit_retry_after = { data: 120 };
    expect(await applyPromoCode({ reference: REFERENCE, code: "LAUNCH15" })).toMatchObject({
      ok: false,
      code: "rate_limited",
    });
    expect(rpc.mock.calls.map(([name]) => name)).not.toContain("checkout_apply_promo");
  });

  it("refuses an empty code without asking the database", async () => {
    withCookie();
    expect(await applyPromoCode({ reference: REFERENCE, code: "   " })).toEqual({
      ok: false,
      code: "promo_invalid",
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("removePromoCode (spec 0032)", () => {
  beforeEach(() => {
    cookieJar.clear();
    rpc.mockClear();
  });

  it("needs the checkout cookie", async () => {
    expect(await removePromoCode({ reference: REFERENCE })).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("removes the code from the hold", async () => {
    withCookie();
    rpcAnswers.checkout_remove_promo = { data: true };
    expect(await removePromoCode({ reference: REFERENCE })).toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenCalledWith("checkout_remove_promo", { p_booking_id: BOOKING_ID });
  });
});
