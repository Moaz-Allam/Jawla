import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";
import { checkoutToken, paymentCancelToken } from "./tokens";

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
// The trip's age rule that startCheckout reads before a hold with children.
let departureRow: Record<string, unknown> | null = null;
const createAdminClient = vi.fn(() => ({
  schema: () => ({ rpc }),
  from: (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({
        data: table === "departures" ? departureRow : bookingRow,
        error: null,
      }),
    };
    return query;
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));

const settleOpenPayment = vi.fn(async () => "failed");
vi.mock("./payment-flow", () => ({ settleOpenPayment }));
const provider = {
  name: "fake" as const,
  createCheckout: vi.fn(async (input: { customer?: { ref: string; saveCard: boolean } }) => ({
    sessionId: "cs_fake_1",
    url: "http://127.0.0.1:3100/api/payments/fake/cs_fake_1",
    customerAttached: input.customer !== undefined,
  })),
  expireCheckout: vi.fn(async () => ({ expired: true })),
};
const savedCardsEnabled = vi.fn(() => false);
vi.mock("@/lib/payments", () => ({ getPaymentProvider: () => provider, savedCardsEnabled }));
// Spec 0029: saved cards, off unless a test turns them on.
const touristUserId = vi.fn(async (): Promise<string | null> => "user-1");
vi.mock("@/lib/tourists/queries", () => ({ touristUserId }));
const checkoutCustomer = vi.fn(async (userId: string | null, saveCard: boolean) =>
  userId && saveCard ? { ref: "ref-1", saveCard } : undefined,
);
const notePaymentSavesCard = vi.fn(async () => undefined);
vi.mock("@/lib/tourists/saved-cards", () => ({ checkoutCustomer, notePaymentSavesCard }));
// Spec 0019 AC-10: a guest unless a test signs a tourist in.
const loadCheckoutAccount = vi.fn(async (): Promise<unknown> => null);
const saveMyDetails = vi.fn(async (): Promise<unknown> => ({ ok: true }));
vi.mock("@/lib/tourists/details", () => ({ loadCheckoutAccount, saveMyDetails }));

const { startCheckout, cancelReservation, payBooking } = await import("./actions");

const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const REFERENCE = "BK-7KQ2MX";
const reserve = {
  departureId: "f0000000-0000-4000-8000-000000000011",
  adults: 2,
  children: 1,
  turnstileToken: "token",
  locale: "ar" as const,
  analyticsId: "0192f7a0-1c2b-7d3e-8f40-5a6b7c8d9e0f",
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
    group_price_piasters: null,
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
    trip: { title: "Trip", slug: "trip", child_max_age: 11, status: "published" },
    agency: { name: "Agency" },
    travelers: [],
    payments: [],
  };
}

const PAYMENT_ID = "a0000000-0000-4000-8000-000000000001";
const openPayment = {
  id: PAYMENT_ID,
  status: "PENDING",
  provider_session_id: "cs_fake_0",
  checkout_url: "http://127.0.0.1:3100/api/payments/fake/cs_fake_0",
  failure_reason: null,
  created_at: "2026-10-10T10:00:00Z",
};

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
  loadCheckoutAccount.mockResolvedValue(null);
  saveMyDetails.mockResolvedValue({ ok: true });
  bookingRow = booking();
  departureRow = {
    trip: { min_age: null, child_max_age: 11, child_price_per_person_piasters: 90000 },
  };
});

describe("startCheckout", () => {
  it("refuses children on a trip whose minimum age leaves them out, before any hold", async () => {
    departureRow = {
      trip: { min_age: 16, child_max_age: 11, child_price_per_person_piasters: 90000 },
    };
    rpcAnswers.consume_rate_limit = { data: 0 };
    expect(await startCheckout(reserve)).toEqual({ ok: false, code: "children_not_allowed" });
    expect(rpc).not.toHaveBeenCalledWith("checkout_create_hold", expect.anything());
    // Adults only still reach the hold.
    rpcAnswers.checkout_create_hold = {
      error: { code: "P0001", message: "seats_unavailable", details: '{"available" : 2}' },
    };
    await startCheckout({ ...reserve, children: 0 });
    expect(rpc).toHaveBeenCalledWith("checkout_create_hold", expect.anything());
  });

  it("tries the hold once more when a price edit raced it (spec 0024), and only once", async () => {
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.checkout_create_hold = {
      error: { code: "P0001", message: "invalid_snapshot" },
    };
    await expect(startCheckout(reserve)).rejects.toThrow("startCheckout failed (P0001)");
    const holds = rpc.mock.calls.filter(([name]) => name === "checkout_create_hold");
    expect(holds).toHaveLength(2);
  });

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
      p_analytics_id: "0192f7a0-1c2b-7d3e-8f40-5a6b7c8d9e0f",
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
      `leal_ck_${REFERENCE}`,
      checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }),
      { httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: 86400 },
    );
  });
});

describe("payBooking (AC-21)", () => {
  const withCookie = () =>
    cookieJar.set(`leal_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));

  function startAnswers() {
    rpcAnswers.checkout_save_details = { data: null };
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.checkout_start_payment = {
      data: [
        {
          payment_id: PAYMENT_ID,
          amount_piasters: 240000,
          currency: "EGP",
          hold_expires_at: "2026-10-10T10:10:00Z",
        },
      ],
    };
    rpcAnswers.checkout_payment_session = { data: "PENDING" };
  }

  it("is not found without the checkout cookie, and touches nothing (AC-14)", async () => {
    expect(await payBooking(details)).toEqual({ ok: false, code: "not_found" });
    expect(rpc).not.toHaveBeenCalled();
    expect(provider.createCheckout).not.toHaveBeenCalled();
  });

  it("is not found with another booking's token", async () => {
    cookieJar.set(
      `leal_ck_${REFERENCE}`,
      checkoutToken({ id: "b0000000-0000-4000-8000-000000000002", tokenVersion: 1 }),
    );
    expect(await payBooking(details)).toEqual({ ok: false, code: "not_found" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns every wrong field at once (AC-15)", async () => {
    withCookie();
    const result = await payBooking({ ...details, phone: "0100", nationality: "" });
    expect(result).toMatchObject({
      ok: false,
      fields: { phone: "invalid_phone", nationality: "invalid_nationality" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("saves normalized details through the database function (AC-15)", async () => {
    withCookie();
    startAnswers();
    await payBooking(details);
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

  it("never saves details to an account for a guest (spec 0019 AC-10)", async () => {
    withCookie();
    startAnswers();
    await payBooking(details);
    expect(saveMyDetails).not.toHaveBeenCalled();
  });

  it("books a signed in tourist with the account email and the saved name and nationality (spec 0019 AC-10)", async () => {
    withCookie();
    startAnswers();
    loadCheckoutAccount.mockResolvedValue({
      email: "mona.account@example.com",
      details: { fullName: "Mona Saved", phone: "+201000000000", nationality: "GB" },
    });
    await payBooking({ ...details, email: "someone.else@example.com", nationality: "FR" });
    expect(rpc).toHaveBeenCalledWith("checkout_save_details", {
      p_booking_id: BOOKING_ID,
      p_email: "mona.account@example.com",
      p_phone: "+201001234567",
      p_nationality: "GB",
      p_travelers: [
        { full_name: "Mona Saved", type: "adult" },
        { full_name: "Yusuf", type: "child" },
      ],
    });
    // The phone is the tourist's to change; the result is kept for next time.
    expect(saveMyDetails).toHaveBeenCalledWith({
      fullName: "Mona Saved",
      phone: "+201001234567",
      nationality: "GB",
    });
    expect(provider.createCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ customerEmail: "mona.account@example.com" }),
    );
  });

  it("saves a first booking's details as typed for a signed in tourist (spec 0019 AC-10)", async () => {
    withCookie();
    startAnswers();
    loadCheckoutAccount.mockResolvedValue({ email: "mona.account@example.com", details: null });
    await payBooking(details);
    expect(saveMyDetails).toHaveBeenCalledWith({
      fullName: "Mona Adel",
      phone: "+201001234567",
      nationality: "EG",
    });
  });

  it("saves a card only when saved cards are on, a tourist is signed in, and they ticked it (spec 0029 AC-A1, AC-A2)", async () => {
    withCookie();
    startAnswers();
    loadCheckoutAccount.mockResolvedValue({ email: "mona.account@example.com", details: null });

    // Off: the provider gets exactly the request it got before saved cards existed.
    await payBooking({ ...details, saveCard: true });
    expect(touristUserId).not.toHaveBeenCalled();
    expect(provider.createCheckout.mock.lastCall![0]).not.toHaveProperty("customer");
    expect(notePaymentSavesCard).not.toHaveBeenCalled();

    savedCardsEnabled.mockReturnValue(true);
    await payBooking(details);
    expect(provider.createCheckout.mock.lastCall![0]).not.toHaveProperty("customer");
    expect(notePaymentSavesCard).not.toHaveBeenCalled();

    await payBooking({ ...details, saveCard: true });
    expect(provider.createCheckout.mock.lastCall![0]).toMatchObject({
      customer: { ref: "ref-1", saveCard: true },
    });
    expect(notePaymentSavesCard).toHaveBeenCalledTimes(1);

    // The provider refused the saved card part: still paid, and nothing is noted to keep.
    provider.createCheckout.mockResolvedValueOnce({
      sessionId: "cs_fake_1",
      url: "http://127.0.0.1:3100/api/payments/fake/cs_fake_1",
      customerAttached: false,
    });
    expect(await payBooking({ ...details, saveCard: true })).toMatchObject({ ok: true });
    expect(notePaymentSavesCard).toHaveBeenCalledTimes(1);

    // A guest who sends the box is still a guest.
    loadCheckoutAccount.mockResolvedValue(null);
    await payBooking({ ...details, saveCard: true });
    expect(provider.createCheckout.mock.lastCall![0]).not.toHaveProperty("customer");
    savedCardsEnabled.mockReturnValue(false);
  });

  it("pays on when the account cannot be read or the details cannot be saved (spec 0019 AC-10)", async () => {
    withCookie();
    startAnswers();
    loadCheckoutAccount.mockRejectedValueOnce(new Error("auth down"));
    expect(await payBooking(details)).toMatchObject({ ok: true });
    expect(saveMyDetails).not.toHaveBeenCalled();

    loadCheckoutAccount.mockResolvedValue({ email: "mona.account@example.com", details: null });
    saveMyDetails.mockRejectedValueOnce(new Error("db down"));
    expect(await payBooking(details)).toMatchObject({ ok: true });
  });

  it("passes on the database's hold_expired refusal (AC-15)", async () => {
    withCookie();
    rpcAnswers.checkout_save_details = { error: { code: "P0001", message: "hold_expired" } };
    expect(await payBooking(details)).toEqual({ ok: false, code: "hold_expired", detail: {} });
    expect(provider.createCheckout).not.toHaveBeenCalled();
  });

  it("sends each other traveler's nationality and points at the one missing (spec 0034)", async () => {
    withCookie();
    bookingRow = {
      ...booking(),
      trip: {
        ...(booking().trip as Record<string, unknown>),
        standard: true,
        add_ons_en: [{ key: "1:snorkel", text: "Snorkeling", egp: 350, foreignEgp: 700 }],
        add_ons_ar: [{ key: "1:snorkel", text: "الغطس" }],
      },
    };
    rpcAnswers.checkout_save_details = { data: null };
    rpcAnswers.checkout_set_add_ons = {
      error: { code: "P0001", message: "nationality_required" },
    };
    expect(
      await payBooking({
        ...details,
        travelers: [details.travelers[0]!, { ...details.travelers[1]!, nationality: "" }],
        addOns: ["1:snorkel"],
      }),
    ).toMatchObject({
      ok: false,
      code: "nationality_required",
      fields: { "travelers.1.nationality": "nationality_required" },
    });
    expect(provider.createCheckout).not.toHaveBeenCalled();
  });

  it("returns field errors before anything else", async () => {
    withCookie();
    expect(await payBooking({ ...details, email: "nope" })).toMatchObject({
      ok: false,
      fields: { email: "invalid_email" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("saves, starts one payment with the settings, and opens an XPay session for exactly the total", async () => {
    withCookie();
    startAnswers();
    expect(await payBooking(details)).toEqual({
      ok: true,
      data: { redirectTo: "http://127.0.0.1:3100/api/payments/fake/cs_fake_1", external: true },
    });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      "checkout_save_details",
      "consume_rate_limit",
      "checkout_start_payment",
      "checkout_payment_session",
    ]);
    // G1 review: at most 6 payment starts per address in 10 minutes, keyed by the address hash.
    expect(rpc.mock.calls[1]?.[1]).toMatchObject({ p_max: 6, p_window_seconds: 600 });
    expect(String(rpc.mock.calls[1]?.[1]?.p_key)).toMatch(/^pay:[0-9a-f]{64}$/);
    expect(rpc.mock.calls[2]?.[1]).toEqual({
      p_booking_id: BOOKING_ID,
      p_provider: "fake",
      p_max_attempts: platform.maxPaymentAttempts,
      p_hold_minutes: platform.holdTtlMinutes,
      p_min_window_minutes: platform.minPayWindowMinutes,
    });
    const [checkout] = provider.createCheckout.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(checkout).toMatchObject({
      bookingReference: REFERENCE,
      bookingId: BOOKING_ID,
      paymentId: PAYMENT_ID,
      amount: { amountPiasters: 240000, currency: "EGP" },
      customerEmail: "mona@example.com",
      locale: "en",
      idempotencyKey: PAYMENT_ID,
      returnUrl: `http://localhost:3000/checkout/${REFERENCE}/return?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `http://localhost:3000/checkout/${REFERENCE}?payment=cancelled&ct=${paymentCancelToken(PAYMENT_ID)}`,
    });
    expect(checkout.lineItems).toEqual([
      {
        name: expect.stringMatching(/^Trip, .+ \(adult\)$/),
        unitAmountPiasters: 150000,
        quantity: 1,
      },
      {
        name: expect.stringMatching(/^Trip, .+ \(child\)$/),
        unitAmountPiasters: 90000,
        quantity: 1,
      },
    ]);
    expect(JSON.stringify(checkout.lineItems)).not.toContain("Mona");
    expect(rpc.mock.calls[3]?.[1]).toEqual({
      p_payment_id: PAYMENT_ID,
      p_session_id: "cs_fake_1",
      p_checkout_url: "http://127.0.0.1:3100/api/payments/fake/cs_fake_1",
    });
  });

  it("sends one line for exactly the discounted total when a promo code is applied (spec 0032)", async () => {
    withCookie();
    bookingRow = {
      ...booking(),
      total_piasters: 204000,
      promo_code: "LAUNCH15",
      promo_percent: 15,
      discount_piasters: 36000,
      promo: { ends_at: "2027-01-31T22:00:00Z" },
    };
    startAnswers();
    rpcAnswers.checkout_start_payment = {
      data: [
        {
          payment_id: PAYMENT_ID,
          amount_piasters: 204000,
          currency: "EGP",
          hold_expires_at: "2026-10-10T10:10:00Z",
        },
      ],
    };
    await payBooking(details);
    const [checkout] = provider.createCheckout.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(checkout.amount).toEqual({ amountPiasters: 204000, currency: "EGP" });
    expect(checkout.lineItems).toEqual([
      {
        name: "Trip, Oct 20, 2026 (2 travelers, promo LAUNCH15)",
        unitAmountPiasters: 204000,
        quantity: 1,
      },
    ]);
  });

  it("adds the add-ons as one line, so the lines add up to the total (spec 0034)", async () => {
    withCookie();
    bookingRow = {
      ...booking(),
      total_piasters: 240000 + 105000,
      add_ons: [
        {
          key: "1:snorkel",
          label: "Snorkeling",
          label_ar: "الغطس",
          egp_piasters: 35000,
          foreign_piasters: 70000,
        },
      ],
      add_ons_piasters: 105000,
      add_ons_egyptians: 1,
      add_ons_others: 1,
    };
    startAnswers();
    rpcAnswers.checkout_start_payment = {
      data: [
        {
          payment_id: PAYMENT_ID,
          amount_piasters: 345000,
          currency: "EGP",
          hold_expires_at: "2026-10-10T10:10:00Z",
        },
      ],
    };
    await payBooking(details);
    const [checkout] = provider.createCheckout.mock.calls[0] as unknown as [
      Record<string, unknown> & { lineItems: { unitAmountPiasters: number; quantity: number }[] },
    ];
    expect(
      checkout.lineItems.reduce((sum, item) => sum + item.unitAmountPiasters * item.quantity, 0),
    ).toBe(345000);
    expect(checkout.lineItems.at(-1)).toEqual({
      name: "Trip, Oct 20, 2026 (add-ons for 2 travelers)",
      unitAmountPiasters: 105000,
      quantity: 1,
    });
  });

  it("charges a custom trip's one price for the group as one line, on the account's email (spec 0033)", async () => {
    withCookie();
    bookingRow = {
      ...booking(),
      adult_price_piasters: null,
      child_price_piasters: null,
      group_price_piasters: 1800000,
      total_piasters: 1800000,
      lead_email: "account@example.com",
      trip: { title: "Our Sinai", slug: null, child_max_age: 11, status: "private" },
    };
    startAnswers();
    rpcAnswers.checkout_start_payment = {
      data: [
        {
          payment_id: PAYMENT_ID,
          amount_piasters: 1800000,
          currency: "EGP",
          hold_expires_at: "2026-10-10T10:10:00Z",
        },
      ],
    };
    await payBooking(details);
    const [checkout] = provider.createCheckout.mock.calls[0] as unknown as [
      Record<string, unknown> & { lineItems: { name: string }[] },
    ];
    expect(checkout.amount).toEqual({ amountPiasters: 1800000, currency: "EGP" });
    expect(checkout.lineItems).toMatchObject([{ unitAmountPiasters: 1800000, quantity: 1 }]);
    expect(checkout.lineItems[0]!.name).toContain("Our Sinai");
    // Whatever address the form sent, the booking keeps its account's.
    expect(checkout.customerEmail).toBe("account@example.com");
  });

  it("fails the payment as provider_error when XPay is unreachable; the tourist was not charged", async () => {
    withCookie();
    startAnswers();
    provider.createCheckout.mockRejectedValueOnce(
      new Error("XPay session create failed: timed out."),
    );
    expect(await payBooking(details)).toEqual({ ok: false, code: "payment_unavailable" });
    expect(rpc).toHaveBeenCalledWith("checkout_payment_failed", {
      p_payment_id: PAYMENT_ID,
      p_reason: "provider_error",
    });
    expect(rpc.mock.calls.map(([name]) => name)).not.toContain("checkout_payment_session");
  });

  it("passes on the attempts limit and the minimum window with their numbers", async () => {
    withCookie();
    rpcAnswers.checkout_save_details = { data: null };
    rpcAnswers.consume_rate_limit = { data: 0 };
    rpcAnswers.checkout_start_payment = {
      error: { code: "P0001", message: "payment_attempts_exhausted", details: '{"max": 3}' },
    };
    expect(await payBooking(details)).toEqual({
      ok: false,
      code: "payment_attempts_exhausted",
      detail: { max: 3 },
    });
    rpcAnswers.checkout_start_payment = {
      error: { code: "P0001", message: "payment_window_too_short", details: '{"minutes": 3}' },
    };
    expect(await payBooking(details)).toMatchObject({
      ok: false,
      code: "payment_window_too_short",
    });
    expect(provider.createCheckout).not.toHaveBeenCalled();
  });

  it("settles an open payment first; money already taken goes to the booking page", async () => {
    withCookie();
    bookingRow = { ...booking(), status: "PAYMENT_PENDING", payments: [openPayment] };
    settleOpenPayment.mockResolvedValueOnce("paid");
    expect(await payBooking(details)).toEqual({
      ok: true,
      data: { redirectTo: `/bookings/${REFERENCE}`, external: false },
    });
    expect(settleOpenPayment).toHaveBeenCalledWith(BOOKING_ID, "replaced");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses to start while the open payment cannot be settled", async () => {
    withCookie();
    bookingRow = { ...booking(), status: "PAYMENT_PENDING", payments: [openPayment] };
    settleOpenPayment.mockResolvedValueOnce("unavailable");
    expect(await payBooking(details)).toEqual({ ok: false, code: "payment_unavailable" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sends the tourist to the booking page when an early webhook already confirmed it", async () => {
    withCookie();
    startAnswers();
    rpcAnswers.checkout_payment_session = { data: "PAID" };
    expect(await payBooking(details)).toEqual({
      ok: true,
      data: { redirectTo: `/bookings/${REFERENCE}`, external: false },
    });
  });
});

describe("cancelReservation", () => {
  it("does nothing without the cookie (AC-16)", async () => {
    expect(await cancelReservation({ reference: REFERENCE })).toEqual({
      ok: true,
      data: { redirectTo: null },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("ends the hold with the cookie", async () => {
    cookieJar.set(`leal_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    rpcAnswers.checkout_cancel_hold = { data: true };
    expect(await cancelReservation({ reference: REFERENCE })).toEqual({
      ok: true,
      data: { redirectTo: null },
    });
    expect(rpc).toHaveBeenCalledWith("checkout_cancel_hold", { p_booking_id: BOOKING_ID });
  });

  it("ends nothing while XPay cannot be asked", async () => {
    cookieJar.set(`leal_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    settleOpenPayment.mockResolvedValueOnce("unavailable");
    expect(await cancelReservation({ reference: REFERENCE })).toEqual({
      ok: false,
      code: "payment_unavailable",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("settles an open payment first, then ends the hold", async () => {
    cookieJar.set(`leal_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    bookingRow = { ...booking(), status: "PAYMENT_PENDING", payments: [openPayment] };
    expect(await cancelReservation({ reference: REFERENCE })).toEqual({
      ok: true,
      data: { redirectTo: null },
    });
    expect(settleOpenPayment).toHaveBeenCalledWith(BOOKING_ID, "cancelled");
    expect(rpc).toHaveBeenCalledWith("checkout_cancel_hold", { p_booking_id: BOOKING_ID });
  });

  it("stops when XPay says it was already paid, and sends the tourist to the booking (AC-16)", async () => {
    cookieJar.set(`leal_ck_${REFERENCE}`, checkoutToken({ id: BOOKING_ID, tokenVersion: 1 }));
    bookingRow = { ...booking(), status: "PAYMENT_PENDING", payments: [openPayment] };
    settleOpenPayment.mockResolvedValueOnce("paid");
    expect(await cancelReservation({ reference: REFERENCE })).toEqual({
      ok: true,
      data: { redirectTo: `/bookings/${REFERENCE}` },
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});
