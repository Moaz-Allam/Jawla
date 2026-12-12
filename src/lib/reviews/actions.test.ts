import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0022 AC-4 (rule 9 as amended 2026-12-11): a traveller writes, edits, or deletes the review of
// a completed booking. Access is checked exactly as the booking page checks it (the link or checkout
// token through `openBookingPage`, which counts failed checks, then a signed in tourist's own
// session); both paths write with the service role (the token path for the booking it opened, as
// `link` or `browser`; the account path for the session's user id, checked again in Postgres);
// nothing is written without access; a new review alerts the team with its stars only, and the
// alert and the event carry no text, name, or reference.

const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const REVIEW_ID = "c0000000-0000-4000-8000-000000000001";
const REFERENCE = "BK-7KQ2MX";
const USER_ID = "00000000-0000-4000-8000-0000000000a1";
const COMMENT = "  Great guide,\r\nand the 7am start was worth it.  ";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const openBookingPage = vi.fn(
  async (..._args: unknown[]): Promise<unknown> => null, // eslint-disable-line @typescript-eslint/no-unused-vars
);
vi.mock("@/lib/bookings/booking-page", () => ({ openBookingPage }));
const touristBookingAccess = vi.fn(async (_reference: string) => false); // eslint-disable-line @typescript-eslint/no-unused-vars
const touristUserId = vi.fn(async (): Promise<string | null> => null);
vi.mock("@/lib/tourists/queries", () => ({ touristBookingAccess, touristUserId }));

type Answer = { data: unknown; error: { code: string; message: string } | null };
const created: Answer = {
  data: [{ review_id: REVIEW_ID, booking_id: BOOKING_ID, created: true }],
  error: null,
};
let adminAnswer: Answer = created;
const adminRpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => adminAnswer); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: () => ({ rpc: adminRpc }),
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: { id: BOOKING_ID, analytics_id: "ph-1", locale: "ar" },
          error: null,
        }),
      };
      return query;
    },
  }),
}));

let withinLimit = true;
const consumeRateLimit = vi.fn(async (..._args: unknown[]) => ({ ok: withinLimit })); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("@/lib/bookings/rate-limit", () => ({ consumeRateLimit }));

const sendOpsAlert = vi.fn(async (..._args: unknown[]) => undefined); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("@/lib/bookings/notifications", () => ({ sendOpsAlert }));
const captureServerEvent = vi.fn(async (..._args: unknown[]) => undefined); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("@/lib/observability/server-analytics", () => ({ captureServerEvent }));

const { deleteReview, saveReview } = await import("./actions");
const { checkoutCookieName, viewCookieName } = await import("@/lib/bookings/tokens");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const save = (fields: Partial<Record<"rating" | "comment" | "reference", string>> = {}) =>
  saveReview(null, form({ reference: REFERENCE, rating: "4", comment: COMMENT, ...fields }));
const remove = () => deleteReview(null, form({ reference: REFERENCE }));

beforeEach(() => {
  vi.clearAllMocks();
  cookieJar.clear();
  adminAnswer = created;
  withinLimit = true;
  openBookingPage.mockResolvedValue(null);
  touristBookingAccess.mockResolvedValue(false);
  touristUserId.mockResolvedValue(null);
});

describe("saveReview", () => {
  it("refuses a bad rating or comment before any access check", async () => {
    for (const rating of ["0", "6", "4.5", "", "five"]) {
      expect(await save({ rating })).toEqual({ ok: false, code: "invalid_rating" });
    }
    expect(await save({ comment: "Too short" })).toEqual({ ok: false, code: "invalid_comment" });
    expect(await save({ comment: "x".repeat(1001) })).toEqual({
      ok: false,
      code: "invalid_comment",
    });
    expect(await save({ comment: `Nice trip ${String.fromCodePoint(0x202e)}reversed` })).toEqual({
      ok: false,
      code: "invalid_comment",
    });
    expect(await save({ reference: "BK-NOPE" })).toEqual({ ok: false, code: "not_found" });
    expect(openBookingPage).not.toHaveBeenCalled();
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("is not found without a token or an account, and writes nothing (rule 9)", async () => {
    expect(await save()).toEqual({ ok: false, code: "not_found" });
    expect(adminRpc).not.toHaveBeenCalled();
    expect(sendOpsAlert).not.toHaveBeenCalled();
  });

  it("is not found for a tourist session without access to this booking, and writes nothing", async () => {
    touristUserId.mockResolvedValue(USER_ID);
    expect(await save()).toEqual({ ok: false, code: "not_found" });
    expect(touristBookingAccess).toHaveBeenCalledWith(REFERENCE);
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("checks the page's tokens through openBookingPage with the client address (failed checks counted)", async () => {
    cookieJar.set(viewCookieName(REFERENCE), "link-token");
    cookieJar.set(checkoutCookieName(REFERENCE), "checkout-token");
    await save();
    expect(openBookingPage).toHaveBeenCalledWith(
      REFERENCE,
      { linkToken: "link-token", cookieToken: "checkout-token" },
      "203.0.113.7",
    );
  });

  it("writes the plain text for the booking the link opened, then alerts with the stars only", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    expect(await save()).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenCalledWith("save_review_by_token", {
      p_booking_id: BOOKING_ID,
      p_via: "link",
      p_rating: 4,
      p_comment: "Great guide,\nand the 7am start was worth it.",
    });
    expect(touristUserId).not.toHaveBeenCalled();
    expect(sendOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "review_posted", reference: REFERENCE, detail: "4 stars" }),
      `${REVIEW_ID}:review_posted`,
    );
    const alert = JSON.stringify(sendOpsAlert.mock.calls);
    expect(alert).not.toContain("Great guide");
    expect(captureServerEvent).toHaveBeenCalledWith(
      "review_posted",
      { analyticsId: "ph-1", bookingId: BOOKING_ID },
      { stars: 4, via: "link", locale: "ar" },
    );
    expect(JSON.stringify(captureServerEvent.mock.calls)).not.toContain(REFERENCE);
  });

  it("writes as `browser` when the checkout cookie opened the booking", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "cookie" });
    await save();
    expect(adminRpc).toHaveBeenCalledWith(
      "save_review_by_token",
      expect.objectContaining({ p_via: "browser" }),
    );
  });

  it("writes through the account writer for a signed in tourist with access", async () => {
    touristUserId.mockResolvedValue(USER_ID);
    touristBookingAccess.mockResolvedValue(true);
    expect(await save()).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenCalledWith("save_review_by_account", {
      p_user_id: USER_ID,
      p_reference: REFERENCE,
      p_rating: 4,
      p_comment: "Great guide,\nand the 7am start was worth it.",
    });
  });

  it("alerts on an edit with the booking only, once a day per review, and sends the edit event", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    adminAnswer = {
      data: [{ review_id: REVIEW_ID, booking_id: BOOKING_ID, created: false }],
      error: null,
    };
    expect(await save()).toEqual({ ok: true });
    expect(sendOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "review_edited", reference: REFERENCE, detail: null }),
      expect.stringMatching(new RegExp(`^${REVIEW_ID}:review_edited:\\d{4}-\\d{2}-\\d{2}$`)),
    );
    expect(captureServerEvent).toHaveBeenCalledWith(
      "review_edited",
      expect.anything(),
      expect.objectContaining({ stars: 4 }),
    );
  });

  it("refuses past the write limit of an opened booking and writes nothing", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    withinLimit = false;
    expect(await save()).toEqual({ ok: false, code: "rate_limited" });
    expect(await remove()).toEqual({ ok: false, code: "rate_limited" });
    expect(consumeRateLimit).toHaveBeenCalledWith(
      expect.anything(),
      `review:${REFERENCE}`,
      expect.anything(),
    );
    expect(adminRpc).not.toHaveBeenCalled();
    expect(sendOpsAlert).not.toHaveBeenCalled();
  });

  it("counts no write for a booking that did not open", async () => {
    expect(await save()).toEqual({ ok: false, code: "not_found" });
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });

  it("returns the database's refusal codes", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    for (const code of [
      "reviews_off",
      "booking_not_reviewable",
      "review_window_closed",
      "review_final",
      "review_hidden",
      "contact_details",
    ]) {
      adminAnswer = { data: null, error: { code: "P0001", message: code } };
      expect(await save()).toEqual({ ok: false, code });
    }
    expect(sendOpsAlert).not.toHaveBeenCalled();
  });

  it("throws on an unexpected database error", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    adminAnswer = { data: null, error: { code: "XX000", message: "boom" } };
    await expect(save()).rejects.toThrow(/saveReview failed/);
  });

  it("keeps the review when the alert fails", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    sendOpsAlert.mockRejectedValueOnce(new Error("resend down"));
    expect(await save()).toEqual({ ok: true });
  });
});

describe("deleteReview", () => {
  it("is not found without access, and deletes nothing", async () => {
    expect(await remove()).toEqual({ ok: false, code: "not_found" });
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("deletes through the token writer for the booking the link opened", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "link" });
    adminAnswer = { data: null, error: null };
    expect(await remove()).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenCalledWith("delete_review_by_token", {
      p_booking_id: BOOKING_ID,
      p_via: "link",
    });
  });

  it("deletes through the account writer for a signed in tourist with access", async () => {
    touristUserId.mockResolvedValue(USER_ID);
    touristBookingAccess.mockResolvedValue(true);
    adminAnswer = { data: null, error: null };
    expect(await remove()).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenCalledWith("delete_review_by_account", {
      p_user_id: USER_ID,
      p_reference: REFERENCE,
    });
  });

  it("returns the database's refusal codes", async () => {
    openBookingPage.mockResolvedValue({ booking: { id: BOOKING_ID }, via: "cookie" });
    adminAnswer = { data: null, error: { code: "P0001", message: "review_final" } };
    expect(await remove()).toEqual({ ok: false, code: "review_final" });
  });
});
