import { describe, expect, it } from "vitest";
import { platform } from "@/config/platform";
import {
  CANCELLED_STATUS,
  confirmingPayment,
  isCancellable,
  refundPercent,
} from "@/lib/bookings/cancellation";
import { holdEndedWithoutPayment } from "@/lib/bookings/status";
import { stripSensitiveParams } from "@/lib/observability/pii";
import {
  calendarDate,
  hasBookingFilters,
  parseBookingSearch,
  parsePaymentsQuery,
  parseSettlementQuery,
} from "./operations-params";
import {
  bookingNoteSchema,
  cancelBookingSchema,
  settlementBatchSchema,
} from "./operations-schemas";

// Spec 0009 AC-1, AC-2, AC-4, AC-8 to AC-11, AC-14: the refund rule the page shows (the database
// computes the same with clock_timestamp()), the confirming payment, the search and list URL state,
// and the action inputs (each issue message is the action's result code).

const ID = "b0000000-0000-4000-8000-000000000001";
const DEPARTS = "2026-12-10T08:00:00.000Z";

describe("refundPercent (AC-11, brief §19)", () => {
  const at = (iso: string) => new Date(iso);

  it("refunds a customer cancel in full when strictly earlier than 24 hours before departure", () => {
    const base = { initiator: "customer" as const, departsAt: DEPARTS, freeCancellationHours: 24 };
    expect(refundPercent({ ...base, fullRefund: false, now: at("2026-12-09T07:59:59.999Z") })).toBe(
      100,
    );
    expect(refundPercent({ ...base, fullRefund: false, now: at("2026-12-09T08:00:00.000Z") })).toBe(
      0,
    );
    expect(refundPercent({ ...base, fullRefund: false, now: at("2026-12-10T07:00:00.000Z") })).toBe(
      0,
    );
  });

  it("lets the admin refund a late customer cancel in full anyway", () => {
    expect(
      refundPercent({
        initiator: "customer",
        departsAt: DEPARTS,
        freeCancellationHours: 24,
        fullRefund: true,
        now: at("2026-12-10T07:00:00.000Z"),
      }),
    ).toBe(100);
  });

  it("always refunds an agency or Leal cancel in full", () => {
    for (const initiator of ["agency", "admin"] as const) {
      expect(
        refundPercent({
          initiator,
          departsAt: DEPARTS,
          freeCancellationHours: 24,
          fullRefund: false,
          now: at("2026-12-10T07:00:00.000Z"),
        }),
      ).toBe(100);
    }
  });

  it("uses the booking's own cancellation hours (its snapshot)", () => {
    expect(
      refundPercent({
        initiator: "customer",
        departsAt: DEPARTS,
        freeCancellationHours: 48,
        fullRefund: false,
        now: at("2026-12-08T09:00:00.000Z"),
      }),
    ).toBe(0);
  });

  it("names each initiator's cancelled state, and the database's settlement hours stay 24", () => {
    expect(CANCELLED_STATUS).toEqual({
      customer: "CUSTOMER_CANCELLED",
      agency: "AGENCY_CANCELLED",
      admin: "ADMIN_CANCELLED",
    });
    // The settlement guard computes eligible_at = departs_at - 24 hours (pgTAP 100 pins it there).
    expect(platform.settlementEligibleHoursBeforeDeparture).toBe(24);
  });
});

describe("confirmingPayment and isCancellable (AC-11)", () => {
  const payment = (
    id: string,
    status: string,
    paidAt: string | null,
    refundReason: string | null = null,
  ) => ({
    id,
    status,
    paidAt,
    refundReason,
  });

  it("prefers the PAID payment over a refunded duplicate", () => {
    const chosen = confirmingPayment([
      payment("p2", "REFUND_PENDING", "2026-11-01T10:05:00Z", "duplicate_payment"),
      payment("p1", "PAID", "2026-11-01T10:00:00Z"),
    ]);
    expect(chosen?.id).toBe("p1");
  });

  it("takes a refunded payment that is not a duplicate refund, else none", () => {
    expect(
      confirmingPayment([
        payment("p1", "REFUNDED", "2026-11-01T10:00:00Z", null),
        payment("p2", "FAILED", null),
      ])?.id,
    ).toBe("p1");
    expect(
      confirmingPayment([payment("p2", "REFUNDED", "2026-11-01T10:00:00Z", "duplicate_payment")]),
    ).toBeNull();
  });

  it("allows a cancel only while confirmed and before departure + 24 hours", () => {
    expect(isCancellable("CONFIRMED", DEPARTS, new Date("2026-12-11T07:59:59Z"))).toBe(true);
    expect(isCancellable("CONFIRMED", DEPARTS, new Date("2026-12-11T08:00:00Z"))).toBe(false);
    expect(isCancellable("COMPLETED", DEPARTS, new Date("2026-12-01T08:00:00Z"))).toBe(false);
  });
});

describe("the expiry rule matches the database (AC-2)", () => {
  // The same fixtures as pgTAP 100 ("expired: a hold past its time with no open payment").
  const now = Date.parse("2026-11-20T12:00:00Z");
  it("labels a hold past its time with no open payment as expired, and nothing else", () => {
    expect(holdEndedWithoutPayment("CHECKOUT_HOLD", "2026-11-20T11:59:00Z", undefined, now)).toBe(
      true,
    );
    expect(holdEndedWithoutPayment("CHECKOUT_HOLD", "2026-11-20T12:09:00Z", undefined, now)).toBe(
      false,
    );
    expect(holdEndedWithoutPayment("CONFIRMED", "2026-11-20T11:00:00Z", undefined, now)).toBe(
      false,
    );
    expect(
      holdEndedWithoutPayment(
        "PAYMENT_PENDING",
        "2026-11-20T11:59:00Z",
        { status: "PENDING", createdAt: "2026-11-20T11:50:00Z" },
        now,
      ),
    ).toBe(false);
    expect(
      holdEndedWithoutPayment(
        "PAYMENT_PENDING",
        "2026-11-20T11:59:00Z",
        { status: "CREATED", createdAt: "2026-11-20T11:58:00Z" },
        now,
      ),
    ).toBe(true);
  });
});

describe("booking search URL state (AC-1)", () => {
  it("keeps valid filters and drops invalid ones silently", () => {
    expect(
      parseBookingSearch({
        reference: " bk-7h3k9q ",
        customer: "lead@example.com",
        agency: "A0000000-0000-4000-8000-000000000111",
        trip: "not-a-uuid",
        from: "2026-02-30",
        to: "2026-03-29",
        status: "EXPIRED",
        page: "2",
      }),
    ).toEqual({
      reference: "BK-7H3K9Q",
      customer: "lead@example.com",
      agency: "a0000000-0000-4000-8000-000000000111",
      trip: null,
      from: null,
      to: "2026-03-29",
      status: "EXPIRED",
      page: 2,
    });
  });

  it("accepts a reference without BK- and refuses unknown statuses and long customer text", () => {
    const search = parseBookingSearch({
      reference: "7h3k9q",
      status: "LOST",
      customer: "x".repeat(121),
    });
    expect(search.reference).toBe("7H3K9Q");
    expect(search.status).toBeNull();
    expect(search.customer).toBeNull();
    expect(hasBookingFilters(search)).toBe(true);
    expect(hasBookingFilters(parseBookingSearch({ page: "3" }))).toBe(false);
  });

  it("reads only real calendar dates", () => {
    expect(calendarDate("2027-03-26")).toBe("2027-03-26");
    expect(calendarDate("2026-13-01")).toBeNull();
    expect(calendarDate("26-01-01")).toBeNull();
  });

  it("strips the searched customer from analytics addresses (AC-14)", () => {
    expect(
      stripSensitiveParams("/admin/bookings?customer=lead%40example.com&status=CONFIRMED"),
    ).toBe("/admin/bookings?status=CONFIRMED");
  });
});

describe("payments and settlements URL state (AC-4, AC-9)", () => {
  it("defaults the payments tab to All and settlements to Eligible", () => {
    expect(parsePaymentsQuery({ tab: "refunded", page: "x" })).toEqual({
      tab: "refunded",
      page: 1,
    });
    expect(parsePaymentsQuery({ tab: "lost" }).tab).toBe("all");
    expect(parseSettlementQuery({}).status).toBe("ELIGIBLE");
    expect(parseSettlementQuery({ status: "all" }).status).toBe("all");
    expect(parseSettlementQuery({ status: "HELD", from: "2026-12-01" })).toMatchObject({
      status: "HELD",
      from: "2026-12-01",
    });
  });
});

describe("action inputs (AC-8, AC-10, AC-11)", () => {
  const issue = (
    schema: { safeParse: (v: unknown) => { error?: { issues: { message: string }[] } } },
    value: unknown,
  ) => schema.safeParse(value).error?.issues[0]?.message;

  it("takes a note of 1 to 1000 characters", () => {
    expect(
      bookingNoteSchema.parse({ bookingId: ID, body: "  Called the agency.\r\nAll fine. " }),
    ).toEqual({
      bookingId: ID,
      body: "Called the agency.\nAll fine.",
    });
    expect(issue(bookingNoteSchema, { bookingId: ID, body: "   " })).toBe("invalid_note");
    expect(issue(bookingNoteSchema, { bookingId: ID, body: "n".repeat(1001) })).toBe(
      "invalid_note",
    );
  });

  it("checks a settlement batch: ids, action, and what the action needs", () => {
    expect(issue(settlementBatchSchema, { ids: [], action: "process" })).toBe("not_found");
    expect(issue(settlementBatchSchema, { ids: [ID, ID], action: "process" })).toBe("not_found");
    expect(
      issue(settlementBatchSchema, {
        ids: Array(101)
          .fill(0)
          .map((_, i) => `b0000000-0000-4000-8000-${String(i).padStart(12, "0")}`),
        action: "process",
      }),
    ).toBe("too_many");
    expect(issue(settlementBatchSchema, { ids: [ID], action: "pay" })).toBe("invalid_action");
    expect(
      issue(settlementBatchSchema, {
        ids: [ID],
        action: "settle",
        reference: " ",
        paidOn: "2026-11-20",
      }),
    ).toBe("invalid_reference");
    expect(
      issue(settlementBatchSchema, {
        ids: [ID],
        action: "settle",
        reference: "TX-1",
        paidOn: "2026-11-31",
      }),
    ).toBe("invalid_paid_on");
    expect(issue(settlementBatchSchema, { ids: [ID], action: "hold", reason: "" })).toBe(
      "invalid_reason",
    );
    expect(
      settlementBatchSchema.parse({
        ids: [ID],
        action: "settle",
        reference: " TX-1 ",
        paidOn: "2026-11-20",
        reason: "x",
      }),
    ).toEqual({
      ids: [ID],
      action: "settle",
      reference: "TX-1",
      paidOn: "2026-11-20",
      reason: null,
    });
  });

  it("checks a cancel: initiator, reason, the override, and the shown percent", () => {
    expect(
      cancelBookingSchema.parse({
        bookingId: ID,
        initiator: "customer",
        reason: " Asked ",
        fullRefund: "on",
        expectedPercent: "100",
      }),
    ).toEqual({
      bookingId: ID,
      initiator: "customer",
      reason: "Asked",
      fullRefund: true,
      expectedPercent: 100,
    });
    expect(
      issue(cancelBookingSchema, {
        bookingId: ID,
        initiator: "tourist",
        reason: "x",
        expectedPercent: "0",
      }),
    ).toBe("invalid_initiator");
    expect(
      issue(cancelBookingSchema, {
        bookingId: ID,
        initiator: "agency",
        reason: "",
        expectedPercent: "100",
      }),
    ).toBe("invalid_reason");
    expect(
      issue(cancelBookingSchema, {
        bookingId: ID,
        initiator: "agency",
        reason: "x",
        expectedPercent: "50",
      }),
    ).toBe("outcome_changed");
  });
});
