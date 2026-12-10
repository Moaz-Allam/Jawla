import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0019 AC-12, AC-13, AC-15: a tourist's cancellation request. Access is checked exactly as the
// booking page checks it (the link or checkout token through `openBookingPage`, which counts failed
// checks, then a signed in tourist's own session); both paths write with the service role (the token
// path for the booking it opened, as `link` or `browser`; the account path for the session's user id,
// checked again in Postgres), so every request alerts the team; nothing is written without access;
// the alert and the event carry no personal data and never undo the request; a link request is also
// told to the booking's own address (owner 2026-12-10), never with the reason.

const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const REQUEST_ID = "c0000000-0000-4000-8000-000000000001";
const REFERENCE = "BK-7KQ2MX";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const openBookingPage = vi.fn(
  async (..._args: unknown[]): Promise<unknown> => null, // eslint-disable-line @typescript-eslint/no-unused-vars
);
vi.mock("./booking-page", () => ({ openBookingPage }));
const touristBookingAccess = vi.fn(async (_reference: string) => false); // eslint-disable-line @typescript-eslint/no-unused-vars
const touristUserId = vi.fn(async (): Promise<string | null> => null);
vi.mock("@/lib/tourists/queries", () => ({ touristBookingAccess, touristUserId }));
const USER_ID = "00000000-0000-4000-8000-0000000000a1";

type Answer = { data: unknown; error: { code: string; message: string } | null };
const written: Answer = {
  data: [{ request_id: REQUEST_ID, booking_id: BOOKING_ID, created_at: "2026-12-10T10:00:00Z" }],
  error: null,
};
let adminAnswer: Answer = written;
const adminRpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => adminAnswer); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: () => ({ rpc: adminRpc }),
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: { analytics_id: "ph-1" }, error: null }),
      };
      return query;
    },
  }),
}));

const sendOpsAlert = vi.fn(async (..._args: unknown[]) => undefined); // eslint-disable-line @typescript-eslint/no-unused-vars
const sendCancellationRequestNotice = vi.fn(async (..._args: unknown[]) => undefined); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("./notifications", () => ({ sendOpsAlert, sendCancellationRequestNotice }));
const captureServerEvent = vi.fn(async (..._args: unknown[]) => undefined); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("@/lib/observability/server-analytics", () => ({ captureServerEvent }));

const { requestCancellation } = await import("./cancellation-request-actions");
const { checkoutCookieName, viewCookieName } = await import("./tokens");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const ask = (reason = "  My flight was moved. ") =>
  requestCancellation(null, form({ reference: REFERENCE, reason }));

beforeEach(() => {
  vi.clearAllMocks();
  cookieJar.clear();
  adminAnswer = written;
  openBookingPage.mockResolvedValue(null);
  touristBookingAccess.mockResolvedValue(false);
  touristUserId.mockResolvedValue(null);
});

describe("requestCancellation", () => {
  it("refuses a bad reason before any access check", async () => {
    expect(await ask(" ")).toEqual({ ok: false, code: "invalid_reason" });
    expect(await ask("seats_unavailable")).toEqual({ ok: false, code: "invalid_reason" });
    expect(openBookingPage).not.toHaveBeenCalled();
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("is not found without a token or an account, and writes nothing (rule 9)", async () => {
    expect(await ask()).toEqual({ ok: false, code: "not_found" });
    expect(adminRpc).not.toHaveBeenCalled();
    expect(sendOpsAlert).not.toHaveBeenCalled();
  });

  it("is not found for a tourist session without access to this booking, and writes nothing", async () => {
    touristUserId.mockResolvedValue(USER_ID);
    expect(await ask()).toEqual({ ok: false, code: "not_found" });
    expect(touristBookingAccess).toHaveBeenCalledWith(REFERENCE);
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("checks the page's tokens through openBookingPage with the client address (failed checks counted)", async () => {
    cookieJar.set(viewCookieName(REFERENCE), "link-token");
    cookieJar.set(checkoutCookieName(REFERENCE), "checkout-token");
    await ask();
    expect(openBookingPage).toHaveBeenCalledWith(
      REFERENCE,
      { linkToken: "link-token", cookieToken: "checkout-token" },
      "203.0.113.7",
    );
  });

  it("writes with the service role for the booking the token opened, then alerts and sends the event", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    expect(await ask()).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenCalledWith("request_cancellation_by_token", {
      p_booking_id: BOOKING_ID,
      p_via: "link",
      p_reason: "My flight was moved.",
    });
    expect(adminRpc).toHaveBeenCalledTimes(1);
    expect(touristBookingAccess).not.toHaveBeenCalled();
    expect(sendOpsAlert).toHaveBeenCalledWith(
      {
        reason: "cancellation_requested",
        reference: REFERENCE,
        detail: null,
        amount: null,
        adminUrl: expect.stringMatching(new RegExp(`/admin/bookings/${REFERENCE}$`)),
      },
      `${BOOKING_ID}:cancellation_request:${REQUEST_ID}`,
    );
    expect(captureServerEvent).toHaveBeenCalledWith(
      "cancellation_request_sent",
      { analyticsId: "ph-1", bookingId: BOOKING_ID },
      { via: "link" },
    );
    // A forwarded link can ask too: the booking's own address hears of it, keyed by the request.
    expect(sendCancellationRequestNotice).toHaveBeenCalledWith(BOOKING_ID, REQUEST_ID);
    // Never the reason in the alert, the notice, or the event.
    expect(
      JSON.stringify([
        sendOpsAlert.mock.calls,
        sendCancellationRequestNotice.mock.calls,
        captureServerEvent.mock.calls,
      ]),
    ).not.toMatch(/flight/);
  });

  it("records the checkout cookie of the browser that booked as `browser`", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "cookie" });
    expect(await ask()).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenCalledWith(
      "request_cancellation_by_token",
      expect.objectContaining({ p_via: "browser" }),
    );
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    expect(sendCancellationRequestNotice).not.toHaveBeenCalled();
  });

  it("writes for the session's user with the service role when only the account opens the booking", async () => {
    touristUserId.mockResolvedValue(USER_ID);
    touristBookingAccess.mockResolvedValue(true);
    expect(await ask()).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenCalledWith("request_cancellation_by_account", {
      p_user_id: USER_ID,
      p_reference: REFERENCE,
      p_reason: "My flight was moved.",
    });
    expect(sendOpsAlert).toHaveBeenCalledTimes(1);
    expect(sendCancellationRequestNotice).not.toHaveBeenCalled();
    expect(captureServerEvent).toHaveBeenCalledWith(
      "cancellation_request_sent",
      expect.anything(),
      { via: "account" },
    );
  });

  it("passes on the database's refusals by code, with no alert", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    for (const code of ["request_pending", "too_many_requests", "booking_not_cancellable"]) {
      adminAnswer = { data: null, error: { code: "P0001", message: code } };
      expect(await ask()).toEqual({ ok: false, code });
    }
    adminAnswer = {
      data: null,
      error: { code: "23505", message: 'duplicate key "cancellation_requests_one_pending"' },
    };
    expect(await ask()).toEqual({ ok: false, code: "request_pending" });
    expect(sendOpsAlert).not.toHaveBeenCalled();
    expect(sendCancellationRequestNotice).not.toHaveBeenCalled();
  });

  it("keeps the request when the alert or the event fails", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "cookie" });
    sendOpsAlert.mockRejectedValueOnce(new Error("resend down"));
    captureServerEvent.mockRejectedValueOnce(new Error("posthog down"));
    expect(await ask()).toEqual({ ok: true });
  });
});
