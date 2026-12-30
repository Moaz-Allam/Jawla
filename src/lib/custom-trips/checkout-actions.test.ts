import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";

// Spec 0033 AC-14, AC-15: "Book this offer". Only a signed in traveler, only an offer id and the version
// they read come from the form, one checkout at a time, and money that already arrived is never undone.

type Answer = {
  data: unknown;
  error: { code: string; message: string; details?: string } | null;
};
const BOOKING = {
  data: [{ booking_id: "b1", booking_reference: "BK-7KQ2MX", expires_at: "2026-12-30T12:00:00Z" }],
  error: null,
};
const refuse = (message: string, details?: string): Answer => ({
  data: null,
  error: { code: "P0001", message, ...(details ? { details } : {}) },
});

let session: { status: string; email?: string | null };
let answers: Answer[];
const rpc = vi.fn(
  async (name: string, args: Record<string, unknown>) => (void name, void args, answers.shift()!),
);
const createAdminClient = vi.fn(() => ({ schema: () => ({ rpc }) }));
const consumeRateLimit = vi.fn(async (...args: unknown[]) => (void args, { ok: true }) as object);
const endCheckout = vi.fn(async (id: string): Promise<string> => (void id, "ended"));
const setCheckoutCookie = vi.fn(async () => undefined);
const revalidatePath = vi.fn();

vi.mock("@/lib/tourists/queries", () => ({
  getTouristSession: async () => session,
  touristUserId: async () => "user-1",
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));
vi.mock("@/lib/bookings/checkout-end", () => ({ endCheckout, setCheckoutCookie }));
vi.mock("@/lib/bookings/rate-limit", () => ({
  consumeRateLimit,
  retryMinutes: (seconds: number) => Math.ceil(seconds / 60),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
}));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { bookCustomOffer } = await import("./checkout-actions");

const OFFER = "e0000000-0000-4000-8000-000000000001";
function form(change: Record<string, string> = {}) {
  const data = new FormData();
  const fields = { offerId: OFFER, version: "2", locale: "ar", ...change };
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  session = { status: "tourist", email: "a@b.co" };
  answers = [BOOKING];
});

describe("bookCustomOffer", () => {
  it.each([
    ["nobody signed in", { status: "none" }],
    ["an agency or admin login", { status: "other" }],
    ["an account without a confirmed email", { status: "tourist", email: null }],
  ])("refuses %s before anything else", async (_name, who) => {
    session = who;
    expect(await bookCustomOffer(null, form())).toEqual({ ok: false, code: "not_allowed" });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("refuses an odd form without asking the database", async () => {
    const odd: Record<string, string>[] = [
      { offerId: "x" },
      { version: "0" },
      { version: "two" },
      { locale: "fr" },
    ];
    for (const change of odd) {
      expect(await bookCustomOffer(null, form(change))).toEqual({ ok: false, code: "offer_gone" });
    }
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("starts the checkout of the session's account, with every rule from platform.ts and no price from the form", async () => {
    const run = bookCustomOffer(null, form({ price: "1", totalPiasters: "1", userId: "user-2" }));
    await expect(run).rejects.toThrow("redirect /ar/checkout/BK-7KQ2MX");
    const [name, args] = rpc.mock.calls[0]!;
    expect(name).toBe("custom_offer_checkout");
    expect(args).toEqual({
      p_user_id: "user-1",
      p_offer_id: OFFER,
      p_version: 2,
      p_client_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      p_locale: "ar",
      p_hold_minutes: platform.holdTtlMinutes,
      p_cutoff_hours: platform.bookingCutoffHours,
      p_max_active_holds: platform.holdRateLimit.maxActive,
      p_commission_bps: platform.commissionBps,
      p_free_cancellation_hours: platform.freeCancellationHoursBeforeDeparture,
      p_analytics_id: undefined,
    });
    expect(setCheckoutCookie).toHaveBeenCalledWith({ id: "b1", reference: "BK-7KQ2MX" });
  });

  it("stops at the attempts limit with the minutes to wait", async () => {
    consumeRateLimit.mockResolvedValueOnce({ ok: false, retryAfterSeconds: 245 });
    expect(await bookCustomOffer(null, form())).toEqual({
      ok: false,
      code: "rate_limited",
      detail: { minutes: 5 },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(["offer_changed", "offer_gone", "request_closed", "departure_closed"])(
    "passes %s on and reads the offers again",
    async (code) => {
      answers = [refuse(code)];
      expect(await bookCustomOffer(null, form())).toMatchObject({ ok: false, code });
      expect(revalidatePath).toHaveBeenCalledWith("/[locale]/custom-trips", "page");
      expect(setCheckoutCookie).not.toHaveBeenCalled();
    },
  );

  it("asks once more after a deadlock, and only once", async () => {
    const deadlock: Answer = { data: null, error: { code: "40P01", message: "deadlock detected" } };
    answers = [deadlock, BOOKING];
    await expect(bookCustomOffer(null, form())).rejects.toThrow("redirect /ar/checkout/");
    answers = [deadlock, deadlock, BOOKING];
    expect(await bookCustomOffer(null, form())).toEqual({ ok: false, code: "unavailable" });
  });

  describe("with another offer of the request in checkout (AC-15)", () => {
    const other = refuse("other_checkout_open", '{"booking_id": "b0", "reference": "BK-222222"}');

    it("ends that one, then starts this one", async () => {
      answers = [other, BOOKING];
      await expect(bookCustomOffer(null, form())).rejects.toThrow(
        "redirect /ar/checkout/BK-7KQ2MX",
      );
      expect(endCheckout.mock.calls).toEqual([["b0"]]);
    });

    it("opens the booking when it was already paid, and starts nothing", async () => {
      answers = [other];
      endCheckout.mockResolvedValueOnce("paid");
      await expect(bookCustomOffer(null, form())).rejects.toThrow(
        "redirect /ar/bookings/BK-222222",
      );
      expect(rpc).toHaveBeenCalledTimes(1);
    });

    it("starts nothing while the payment provider cannot be asked", async () => {
      answers = [other];
      endCheckout.mockResolvedValueOnce("unavailable");
      expect(await bookCustomOffer(null, form())).toEqual({
        ok: false,
        code: "payment_unavailable",
      });
      expect(rpc).toHaveBeenCalledTimes(1);
    });
  });
});
