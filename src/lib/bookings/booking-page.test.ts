import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./supabase-mock.test-helper";
import { checkoutToken, linkToken } from "./tokens";

// Spec 0004 AC-28, rules 3 and 9: the booking page opens with the link token (view only) or the
// checkout cookie, never with a reference alone; it never reads the tourist's contact details; an
// address over its failed check limit gets no check at all, and failed checks are counted.

const db = createSupabaseMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { loadBookingPage, openBookingPage } = await import("./booking-page");

const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const REFERENCE = "BK-7KQ2MX";
const subject = { id: BOOKING_ID, tokenVersion: 1 };

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: BOOKING_ID,
    reference: REFERENCE,
    status: "CONFIRMED",
    token_version: 1,
    locale: "en",
    hold_expires_at: "2026-10-11T10:10:00Z",
    adults: 2,
    children: 0,
    total_piasters: 300_000,
    departs_at: "2026-10-16T04:00:00Z",
    mandatory_fees: [],
    free_cancellation_hours: 24,
    cancelled_by: null,
    trip: {
      title: "Trip",
      slug: "trip",
      pickup_area: "Dahab",
      pickup_instructions: null,
      itinerary: [],
    },
    agency: { name: "Agency" },
    payments: [{ status: "PAID", created_at: "2026-10-11T10:01:00Z" }],
    refunds: [],
    ...overrides,
  };
}

beforeEach(() => {
  db.reset();
});

describe("loadBookingPage", () => {
  it("opens with the link token, as a view", async () => {
    db.queue("bookings", row());
    const loaded = await loadBookingPage(REFERENCE, { linkToken: linkToken(subject) });
    expect(loaded?.via).toBe("link");
    expect(loaded?.booking).toMatchObject({ reference: REFERENCE, status: "CONFIRMED" });
    expect(loaded?.booking.latestPayment).toEqual({
      status: "PAID",
      createdAt: "2026-10-11T10:01:00Z",
    });
  });

  it("shows the newest cancellation request and counts them, never the reason (spec 0019 AC-13)", async () => {
    db.queue(
      "bookings",
      row({
        cancellation_requests: [
          { status: "DECLINED", created_at: "2026-10-12T10:00:00Z", decline_note: "Too late" },
          { status: "PENDING", created_at: "2026-10-13T10:00:00Z", decline_note: null },
        ],
      }),
    );
    const loaded = await loadBookingPage(REFERENCE, { linkToken: linkToken(subject) });
    expect(loaded?.booking.cancellationRequest).toEqual({
      status: "PENDING",
      createdAt: "2026-10-13T10:00:00Z",
      declineNote: null,
    });
    expect(loaded?.booking.cancellationRequestCount).toBe(2);
    const columns = db.selects
      .filter((read) => read.table === "bookings")
      .map((read) => read.columns)
      .join(" ");
    // The tourist's reason is never read back for the page (only status, time, and the note).
    expect(columns).toContain("cancellation_requests(status, created_at, decline_note)");
  });

  it("has no cancellation request when none was sent", async () => {
    db.queue("bookings", row());
    const loaded = await loadBookingPage(REFERENCE, { linkToken: linkToken(subject) });
    expect(loaded?.booking.cancellationRequest).toBeNull();
    expect(loaded?.booking.cancellationRequestCount).toBe(0);
  });

  it("opens with the checkout cookie, and prefers it when both are present", async () => {
    db.queue("bookings", row());
    const loaded = await loadBookingPage(REFERENCE, {
      cookieToken: checkoutToken(subject),
      linkToken: "wrong",
    });
    expect(loaded?.via).toBe("cookie");
  });

  it("never opens with a reference alone, a wrong token, or the other token's value", async () => {
    expect(await loadBookingPage(REFERENCE, {})).toBeNull();
    expect(db.from).not.toHaveBeenCalled();

    db.queue("bookings", row());
    expect(await loadBookingPage(REFERENCE, { linkToken: "wrong" })).toBeNull();
    // A checkout token pasted as a link token (or the reverse) is still wrong: different labels.
    db.queue("bookings", row());
    expect(await loadBookingPage(REFERENCE, { linkToken: checkoutToken(subject) })).toBeNull();
    db.queue("bookings", row());
    expect(await loadBookingPage(REFERENCE, { cookieToken: linkToken(subject) })).toBeNull();
  });

  it("refuses tokens of an older token version (links revoked later, position 10)", async () => {
    db.queue("bookings", row({ token_version: 2 }));
    expect(await loadBookingPage(REFERENCE, { linkToken: linkToken(subject) })).toBeNull();
  });

  it("refuses a malformed reference without reading anything", async () => {
    expect(await loadBookingPage("BK-ILLEGAL", { linkToken: linkToken(subject) })).toBeNull();
    expect(db.from).not.toHaveBeenCalled();
  });

  it("never selects the tourist's contact details or travelers (rule 3)", async () => {
    db.queue("bookings", row());
    await loadBookingPage(REFERENCE, { linkToken: linkToken(subject) });
    const columns = db.selects.map((s) => s.columns).join(" ");
    for (const forbidden of [
      "lead_email",
      "lead_phone",
      "lead_nationality",
      "booking_travelers",
      "client_hash",
    ]) {
      expect(columns).not.toContain(forbidden);
    }
  });
});

describe("openBookingPage (failed check limit)", () => {
  it("refuses an address over its limit without reading the booking", async () => {
    db.answerRpc("rate_limit_retry_after", { data: 240, error: null });
    expect(
      await openBookingPage(REFERENCE, { linkToken: linkToken(subject) }, "203.0.113.7"),
    ).toBeNull();
    expect(db.from).not.toHaveBeenCalled();
    expect(db.calls("consume_rate_limit")).toHaveLength(0);
  });

  it("counts a failed check against the address hash, 30 per 10 minutes", async () => {
    db.answerRpc("rate_limit_retry_after", { data: 0, error: null });
    db.answerRpc("consume_rate_limit", { data: 0, error: null });
    db.queue("bookings", row());
    expect(await openBookingPage(REFERENCE, { linkToken: "wrong" }, "203.0.113.7")).toBeNull();
    const [args] = db.calls("consume_rate_limit");
    expect(args).toMatchObject({ p_max: 30, p_window_seconds: 600 });
    // Keyed by address and booking: a shared address never locks out other bookings (G1 review).
    expect(String(args?.p_key)).toMatch(/^link:[0-9a-f]{64}:BK-7KQ2MX$/);
    expect(JSON.stringify(db.rpc.mock.calls)).not.toContain("203.0.113.7");
  });

  it("counts nothing for a request without any token (a plain 404)", async () => {
    expect(await openBookingPage(REFERENCE, {}, "203.0.113.7")).toBeNull();
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.from).not.toHaveBeenCalled();
  });

  it("does not count a successful check", async () => {
    db.answerRpc("rate_limit_retry_after", { data: 0, error: null });
    db.queue("bookings", row());
    expect(
      await openBookingPage(REFERENCE, { linkToken: linkToken(subject) }, "203.0.113.7"),
    ).not.toBeNull();
    expect(db.calls("consume_rate_limit")).toHaveLength(0);
  });
});
