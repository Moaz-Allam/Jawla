import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "./supabase-mock.test-helper";

// Spec 0004 AC-29 and AC-34: booking emails are sent under `<booking id>:<kind>`, marked sent only
// after the provider accepted them, never undo the booking when they fail, and the ops email carries
// no tourist contact details.

const db = createSupabaseMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
type SendResult = { status: "sent" } | { status: "skipped"; reason: string };
const sendEmail = vi.fn(async (input: unknown): Promise<SendResult> => {
  void input;
  return { status: "sent" };
});
const opsRecipient = vi.fn(() => "ops@leal.local" as string | null);
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail,
  opsRecipient,
}));

const { sendBookingEmails, sendCancellationRequestNotice, sendDuplicateRefundNotice } =
  await import("./notifications");
const { bookingLinkMatches, parseBookingLinkToken } = await import("@/lib/tourists/booking-link");

const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: BOOKING_ID,
    reference: "BK-7KQ2MX",
    status: "CONFIRMED",
    locale: "ar",
    adults: 2,
    children: 0,
    total_piasters: 600_000,
    departs_at: "2026-10-16T03:00:00Z",
    mandatory_fees: [{ label: "Park entry", per: "person", amount_piasters: 30_000 }],
    free_cancellation_hours: 24,
    token_version: 1,
    trip_id: "c0000000-0000-4000-8000-000000000001",
    departure_id: "d0000000-0000-4000-8000-000000000001",
    lead_email: "mona@example.com",
    cancelled_by: null,
    cancellation_reason: null,
    confirmation_email_sent_at: null,
    ops_email_sent_at: null,
    refund_email_sent_at: null,
    trip: {
      title: "Sunrise Balloon",
      status: "published",
      pickup_area: "Luxor",
      pickup_instructions: null,
      itinerary: [],
    },
    agency: { name: "Nile Tours", disabled_at: null },
    refunds: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  opsRecipient.mockReturnValue("ops@leal.local");
  sendEmail.mockResolvedValue({ status: "sent" });
});

describe("sendBookingEmails", () => {
  it("sends the confirmation in the booking's language and the ops email, each marked after acceptance", async () => {
    db.queue("bookings", row());
    expect(await sendBookingEmails(BOOKING_ID)).toBe(2);

    const [tourist, ops] = sendEmail.mock.calls.map(
      ([input]) =>
        input as unknown as {
          to: string;
          idempotencyKey: string;
          kind: string;
          email: { subject: string; html: string; text: string };
        },
    );
    expect(tourist).toMatchObject({
      to: "mona@example.com",
      idempotencyKey: `${BOOKING_ID}:confirmation`,
    });
    expect(tourist!.email.html).toContain('dir="rtl"');
    expect(tourist!.email.text).toContain("?token=");
    // Spec 0020 AC-1: the sign in link for this booking's lead email, in its language.
    const signIn =
      /https?:\/\/\S+\/ar\/bookings\/(BK-[0-9A-Z]{6})\/sign-in\/open\?token=(\d{10})\.[\w-]{43}/.exec(
        tourist!.email.text,
      );
    expect(signIn).not.toBeNull();
    expect(signIn![1]).toBe(row().reference);
    expect(signIn![0]).toContain("/sign-in/open?token=");
    const token = parseBookingLinkToken(new URL(signIn![0]).searchParams.get("token"));
    expect(token).not.toBeNull();
    expect(
      bookingLinkMatches({ bookingId: BOOKING_ID, leadEmail: "mona@example.com" }, token!),
    ).toBe(true);
    const expiresAt = Number(signIn![2]) * 1000;
    expect(expiresAt - Date.now()).toBeGreaterThan(59 * 60 * 1000);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(60 * 60 * 1000);
    expect(tourist!.email.text).not.toContain(BOOKING_ID);
    expect(ops).toMatchObject({ to: "ops@leal.local", idempotencyKey: `${BOOKING_ID}:ops` });
    expect(ops!.email.text).toContain(
      "/admin/trips/c0000000-0000-4000-8000-000000000001/departures/",
    );
    expect(ops!.email.text + ops!.email.subject).not.toContain("mona@example.com");
    expect(db.calls("checkout_mark_email_sent")).toEqual([
      { p_booking_id: BOOKING_ID, p_kind: "confirmation" },
      { p_booking_id: BOOKING_ID, p_kind: "ops" },
    ]);
  });

  it("warns the team when the trip was hidden while the hold was paid (AC-34)", async () => {
    db.queue(
      "bookings",
      row({
        confirmation_email_sent_at: "2026-10-11T10:00:00Z",
        trip: { ...row().trip, status: "draft" },
      }),
    );
    await sendBookingEmails(BOOKING_ID);
    const [ops] = sendEmail.mock.calls.map(
      ([input]) => input as unknown as { email: { subject: string } },
    );
    expect(ops!.email.subject).toMatch(/^ATTENTION trip hidden: /);
  });

  it("never calls a custom trip hidden, and links the team to its booking (spec 0033)", async () => {
    db.queue(
      "bookings",
      row({
        confirmation_email_sent_at: "2026-10-11T10:00:00Z",
        trip: { ...row().trip, status: "private" },
      }),
    );
    await sendBookingEmails(BOOKING_ID);
    const [ops] = sendEmail.mock.calls.map(
      ([input]) => input as unknown as { email: { subject: string; text: string } },
    );
    expect(ops!.email.subject).not.toContain("hidden");
    expect(ops!.email.text).toContain(`/admin/bookings/${row().reference}`);
    expect(ops!.email.text).not.toContain("/admin/trips/");
  });

  it("sends the refund notice and the ops alert for a booking the system cancelled (AC-24)", async () => {
    db.queue(
      "bookings",
      row({
        status: "ADMIN_CANCELLED",
        cancelled_by: "system",
        cancellation_reason: "seats_unavailable",
        refunds: [
          { amount_piasters: 600_000, currency: "EGP", created_at: "2026-10-11T10:00:00Z" },
        ],
        locale: "en",
      }),
    );
    expect(await sendBookingEmails(BOOKING_ID)).toBe(2);
    const kinds = sendEmail.mock.calls.map(
      ([input]) => (input as unknown as { kind: string }).kind,
    );
    expect(kinds).toEqual(["refund", "ops"]);
    const [refund, ops] = sendEmail.mock.calls.map(
      ([input]) => input as unknown as { email: { text: string; subject: string } },
    );
    expect(refund!.email.text.replace(/ /g, " ")).toContain(
      "A full refund of EGP 6,000 is on its way.",
    );
    expect(ops!.email.subject).toBe(
      "Action needed: BK-7KQ2MX automatic refund (seats_unavailable)",
    );
  });

  it("marks nothing when email is off (skipped), and nothing already sent is sent again", async () => {
    sendEmail.mockResolvedValue({ status: "skipped", reason: "not_configured" });
    db.queue("bookings", row({ ops_email_sent_at: "2026-10-11T10:00:00Z" }));
    expect(await sendBookingEmails(BOOKING_ID)).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(db.calls("checkout_mark_email_sent")).toHaveLength(0);
  });

  it("alerts and carries on when a send fails; the booking is never touched", async () => {
    sendEmail.mockRejectedValueOnce(new Error("Resend refused a confirmation email (500)."));
    sendEmail.mockResolvedValueOnce({ status: "sent" });
    db.queue("bookings", row());
    expect(await sendBookingEmails(BOOKING_ID)).toBe(1);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Booking email failed",
      expect.objectContaining({ kind: "confirmation" }),
    );
    expect(db.calls("checkout_mark_email_sent")).toEqual([
      { p_booking_id: BOOKING_ID, p_kind: "ops" },
    ]);
  });

  it("skips the ops email without a team address", async () => {
    opsRecipient.mockReturnValue(null);
    db.queue("bookings", row({ confirmation_email_sent_at: "2026-10-11T10:00:00Z" }));
    expect(await sendBookingEmails(BOOKING_ID)).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("reads nothing when the caller knows nothing is due", async () => {
    expect(
      await sendBookingEmails(BOOKING_ID, { confirmation: false, ops: false, refund: false }),
    ).toBe(0);
    expect(db.from).not.toHaveBeenCalled();
  });
});

describe("sendDuplicateRefundNotice (AC-26)", () => {
  it("tells the tourist the extra payment is refunded and the booking stays confirmed", async () => {
    db.queue("bookings", {
      id: BOOKING_ID,
      reference: "BK-7KQ2MX",
      locale: "en",
      departs_at: "2026-10-16T03:00:00Z",
      token_version: 1,
      lead_email: "mona@example.com",
      trip: { title: "Sunrise Balloon" },
    });
    db.queue("refunds", { amount_piasters: 600_000, currency: "EGP" });
    await sendDuplicateRefundNotice(BOOKING_ID, "r0000000-0000-4000-8000-000000000001");

    const [input] = sendEmail.mock.calls.map(
      ([call]) =>
        call as unknown as {
          to: string;
          idempotencyKey: string;
          kind: string;
          email: { subject: string; text: string };
        },
    );
    expect(input).toMatchObject({
      to: "mona@example.com",
      idempotencyKey: "r0000000-0000-4000-8000-000000000001:duplicate_refund",
      kind: "refund",
    });
    expect(input!.email.subject).toBe("Your extra payment for BK-7KQ2MX is being refunded");
    expect(input!.email.text.replace(/ /g, " ")).toContain(
      "Your booking stays confirmed, and the extra payment of EGP 6,000 is being refunded in full.",
    );
  });
});

describe("sendCancellationRequestNotice (spec 0019, owner 2026-12-10)", () => {
  const REQUEST_ID = "e0000000-0000-4000-8000-000000000001";
  const booking = {
    id: BOOKING_ID,
    reference: "BK-7KQ2MX",
    locale: "ar",
    departs_at: "2026-10-16T03:00:00Z",
    token_version: 1,
    lead_email: "mona@example.com",
    trip: { title: "Sunrise Balloon" },
  };

  it("tells the booking's address in its language, keyed by the request, with the booking link", async () => {
    db.queue("bookings", booking);
    await sendCancellationRequestNotice(BOOKING_ID, REQUEST_ID);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const input = sendEmail.mock.calls[0]![0] as unknown as {
      to: string;
      idempotencyKey: string;
      kind: string;
      email: { subject: string; html: string; text: string };
    };
    expect(input).toMatchObject({
      to: "mona@example.com",
      idempotencyKey: `${REQUEST_ID}:cancellation_request_notice`,
      kind: "cancellation_request",
    });
    expect(input.email.subject).toBe("طلب إلغاء للحجز BK-7KQ2MX");
    expect(input.email.html).toContain('dir="rtl"');
    expect(input.email.text).toMatch(/\/ar\/bookings\/BK-7KQ2MX\/open\?token=/);
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("sends nothing without a lead email, and never throws when the send fails", async () => {
    db.queue("bookings", { ...booking, lead_email: null });
    await sendCancellationRequestNotice(BOOKING_ID, REQUEST_ID);
    expect(sendEmail).not.toHaveBeenCalled();

    db.queue("bookings", booking);
    sendEmail.mockRejectedValueOnce(new Error("resend down"));
    await expect(sendCancellationRequestNotice(BOOKING_ID, REQUEST_ID)).resolves.toBeUndefined();
  });
});

describe("the agency of a booked custom trip (spec 0033 AC-22)", () => {
  const REQUEST = "e0000000-0000-4000-8000-000000000001";
  const custom = (overrides: Record<string, unknown> = {}) =>
    row({
      agency_id: "a0000000-0000-4000-8000-000000000001",
      agency_email_sent_at: null,
      confirmation_email_sent_at: "2026-10-12T00:00:00Z",
      ops_email_sent_at: "2026-10-12T00:00:00Z",
      discount_piasters: 60_000,
      total_piasters: 540_000,
      trip: {
        ...(row().trip as Record<string, unknown>),
        title_ar: "رحلة المنطاد",
        status: "private",
        custom_request_id: REQUEST,
      },
      ...overrides,
    });
  const answer = (data: string | null) =>
    db.answerRpc("custom_agency_email", { data, error: null });

  it("gets the reference, the full price, and a link, but never who is coming", async () => {
    db.queue("bookings", custom());
    answer("nile@example.com");
    expect(await sendBookingEmails(BOOKING_ID)).toBe(1);
    const input = sendEmail.mock.calls[0]![0] as {
      to: string;
      idempotencyKey: string;
      email: { html: string; text: string };
    };
    expect(input).toMatchObject({
      to: "nile@example.com",
      idempotencyKey: `${BOOKING_ID}:agency`,
    });
    expect(input.email.text).toContain(`/portal/custom-trips/${REQUEST}`);
    expect(input.email.text).toContain("رحلة المنطاد");
    // Leal pays the promo discount, so the agency reads its own price.
    expect(input.email.text).toMatch(/EGP\s6,000/);
    expect(input.email.html + input.email.text).not.toContain("mona@example.com");
  });

  it("goes out once, only for a confirmed custom trip, and waits for an address", async () => {
    answer("nile@example.com");
    db.queue(
      "bookings",
      custom({ agency_email_sent_at: "2026-10-12T00:00:00Z" }),
      custom({ status: "EXPIRED" }),
      custom({ trip: row().trip }),
    );
    for (let i = 0; i < 3; i++) expect(await sendBookingEmails(BOOKING_ID)).toBe(0);
    answer(null);
    db.queue("bookings", custom());
    expect(await sendBookingEmails(BOOKING_ID)).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
