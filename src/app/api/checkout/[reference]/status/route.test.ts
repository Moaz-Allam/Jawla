import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckoutBooking } from "@/lib/bookings/queries";

// Spec 0004 AC-27, AC-28, rule 9: the status route answers only the checkout cookie, carries states
// only, asks the provider only for a pending payment and only when the page asks (`lookup=1`), and
// never reports a hold as expired while a payment is open.

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));
const loadCheckoutBooking =
  vi.fn<(reference: string, token: string | undefined) => Promise<CheckoutBooking | null>>();
vi.mock("@/lib/bookings/queries", () => ({ loadCheckoutBooking }));
const lookupAndApply = vi.fn(async () => "noop" as const);
vi.mock("@/lib/bookings/payment-flow", () => ({ lookupAndApply }));

const { GET } = await import("./route");

const REFERENCE = "BK-7KQ2MX";
const context = { params: Promise.resolve({ reference: REFERENCE }) };
const request = (query = "") =>
  new Request(`http://127.0.0.1:3100/api/checkout/${REFERENCE}/status${query}`);

function booking(overrides: Partial<CheckoutBooking> = {}): CheckoutBooking {
  return {
    id: "b0000000-0000-4000-8000-000000000001",
    tokenVersion: 1,
    reference: REFERENCE,
    status: "PAYMENT_PENDING",
    holdExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    adults: 1,
    children: 0,
    adultPricePiasters: 150_000,
    childPricePiasters: 150_000,
    groupPricePiasters: null,
    totalPiasters: 150_000,
    promo: null,
    addOns: [],
    addOnsPiasters: 0,
    addOnsEgyptians: 0,
    addOnsOthers: 0,
    joinsBy: null,
    hotelName: null,
    departureCity: null,
    departsAt: "2026-10-16T04:00:00Z",
    mandatoryFees: [],
    freeCancellationHours: 24,
    locale: "en",
    analyticsId: null,
    tripId: "t1",
    departureId: "d1",
    trip: {
      title: "Trip",
      slug: "trip",
      childMaxAge: null,
      custom: false,
      join: null,
      addOns: [],
      cities: [],
    },
    agencyName: "Agency",
    lead: { email: "mona@example.com", phone: "+201001234567", nationality: "EG" },
    travelers: [{ position: 1, fullName: "Mona Adel", type: "adult", nationality: "EG" }],
    payments: [
      {
        id: "a0000000-0000-4000-8000-000000000001",
        status: "PENDING",
        sessionId: "cs_1",
        checkoutUrl: "https://pay.example/cs_1",
        failureReason: null,
        createdAt: new Date(Date.now() - 600_000).toISOString(),
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  cookieJar.clear();
});

describe("GET /api/checkout/<reference>/status", () => {
  it("is 404 without the checkout cookie, and the loader gets no token", async () => {
    loadCheckoutBooking.mockResolvedValue(null);
    const response = await GET(request(), context);
    expect(response.status).toBe(404);
    expect(loadCheckoutBooking).toHaveBeenCalledWith(REFERENCE, undefined);
  });

  it("answers states only, never personal data, and is never cached", async () => {
    cookieJar.set(`leal_ck_${REFERENCE}`, "cookie-token");
    loadCheckoutBooking.mockResolvedValue(booking());
    const response = await GET(request(), context);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({ booking: "PAYMENT_PENDING", payment: "PENDING", expired: false });
    expect(JSON.stringify(body)).not.toMatch(/mona|\+20|Mona/);
    expect(lookupAndApply).not.toHaveBeenCalled();
  });

  it("asks the provider only with lookup=1 and only for a pending payment", async () => {
    cookieJar.set(`leal_ck_${REFERENCE}`, "cookie-token");
    loadCheckoutBooking.mockResolvedValue(booking());
    await GET(request("?lookup=1"), context);
    expect(lookupAndApply).toHaveBeenCalledWith("a0000000-0000-4000-8000-000000000001");

    lookupAndApply.mockClear();
    loadCheckoutBooking.mockResolvedValue(
      booking({
        status: "CHECKOUT_HOLD",
        payments: [{ ...booking().payments[0]!, status: "FAILED" }],
      }),
    );
    await GET(request("?lookup=1"), context);
    expect(lookupAndApply).not.toHaveBeenCalled();
  });

  it("never says expired while a payment is open, even after the hold ended (AC-24)", async () => {
    cookieJar.set(`leal_ck_${REFERENCE}`, "cookie-token");
    const ended = new Date(Date.now() - 60_000).toISOString();
    loadCheckoutBooking.mockResolvedValue(booking({ holdExpiresAt: ended }));
    expect((await (await GET(request(), context)).json()).expired).toBe(false);

    loadCheckoutBooking.mockResolvedValue(
      booking({
        status: "CHECKOUT_HOLD",
        holdExpiresAt: ended,
        payments: [{ ...booking().payments[0]!, status: "FAILED" }],
      }),
    );
    expect((await (await GET(request(), context)).json()).expired).toBe(true);
  });
});
