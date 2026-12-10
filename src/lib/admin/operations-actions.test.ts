import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0009 AC-8 to AC-13: refusals keep the database's code and detail; the cancel asks the
// provider only for a new refund, sends the cancellation email, alerts a refund after payout, and
// sends `cancellation_requested` with the initiator and percent only; nothing runs before the check.

const BOOKING = "b0000000-0000-4000-8000-000000000001";
const REFUND = "r0000000-0000-4000-8000-000000000001".replace("r", "e");

const state = {
  rpcResult: null as unknown,
  rpcError: null as { code: string; message: string; details?: string } | null,
  insertError: null as { code: string; message: string } | null,
};
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(async () =>
  state.rpcError ? { data: null, error: state.rpcError } : { data: state.rpcResult, error: null },
);
const inserted = vi.fn();
const supabase = {
  rpc,
  schema: () => ({ rpc }),
  from: (table: string) => ({
    insert: async (values: unknown) => {
      inserted(table, values);
      return { error: state.insertError };
    },
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: { reference: "BK-7H3K9Q", analytics_id: "ph-1" },
          error: null,
        }),
      }),
    }),
  }),
};

const requestRefund = vi.fn<(id: string) => Promise<"requested" | "failed">>(
  async () => "requested",
);
const sendBookingEmails = vi.fn(async () => 1);
const sendOpsAlert = vi.fn(async () => undefined);
const raiseAlert = vi.fn();
const captureServerEvent = vi.fn(async () => undefined);

vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ ok: true, staff: { userId: "u1" }, supabase }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/bookings/payment-flow", () => ({
  requestRefund: (id: string) => requestRefund(id),
}));
vi.mock("@/lib/bookings/notifications", () => ({
  sendBookingEmails: (...args: unknown[]) => sendBookingEmails(...(args as [])),
  sendOpsAlert: (...args: unknown[]) => sendOpsAlert(...(args as [])),
}));
vi.mock("@/lib/observability/alerts", () => ({
  raiseAlert: (...args: unknown[]) => raiseAlert(...args),
}));
vi.mock("@/lib/observability/server-analytics", () => ({
  captureServerEvent: (...args: unknown[]) => captureServerEvent(...(args as [])),
}));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { addBookingNote, cancelBooking, declineCancellationRequest, updateSettlements } =
  await import("./operations-actions");

function form(values: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(key, item);
  }
  return data;
}

const cancelForm = (extra: Record<string, string> = {}) =>
  form({
    bookingId: BOOKING,
    initiator: "customer",
    reason: "Asked to cancel",
    expectedPercent: "100",
    ...extra,
  });

beforeEach(() => {
  state.rpcResult = null;
  state.rpcError = null;
  state.insertError = null;
  for (const mock of [
    rpc,
    inserted,
    requestRefund,
    sendBookingEmails,
    sendOpsAlert,
    raiseAlert,
    captureServerEvent,
  ]) {
    mock.mockClear();
  }
});

describe("addBookingNote (AC-10)", () => {
  it("adds a trimmed note and refuses an empty one before any write", async () => {
    await expect(
      addBookingNote(null, form({ bookingId: BOOKING, body: "  Called.  " })),
    ).resolves.toEqual({
      ok: true,
      data: undefined,
    });
    expect(inserted).toHaveBeenCalledWith("booking_notes", {
      booking_id: BOOKING,
      body: "Called.",
    });
    await expect(addBookingNote(null, form({ bookingId: BOOKING, body: " " }))).resolves.toEqual({
      ok: false,
      code: "invalid_note",
    });
    expect(inserted).toHaveBeenCalledTimes(1);
  });
});

describe("updateSettlements (AC-8, AC-9)", () => {
  it("passes the batch to the database and returns its refusal with the reference", async () => {
    state.rpcError = {
      code: "P0001",
      message: "settlement_refunded",
      details: '{"reference":"BK-7H3K9Q"}',
    };
    const result = await updateSettlements(
      null,
      form({ ids: [BOOKING], action: "settle", reference: " TX-1 ", paidOn: "2026-11-20" }),
    );
    expect(rpc).toHaveBeenCalledWith("update_settlements", {
      p_ids: [BOOKING],
      p_action: "settle",
      p_reference: "TX-1",
      p_paid_on: "2026-11-20",
      p_reason: undefined,
    });
    expect(result).toEqual({
      ok: false,
      code: "settlement_refunded",
      detail: { reference: "BK-7H3K9Q" },
    });
  });

  it("refuses a settle without a reference before calling the database", async () => {
    await expect(
      updateSettlements(null, form({ ids: [BOOKING], action: "settle", paidOn: "2026-11-20" })),
    ).resolves.toEqual({ ok: false, code: "invalid_reference" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("cancelBooking (AC-11 to AC-13)", () => {
  it("asks the provider for the new refund, emails the tourist, and sends the event without personal data", async () => {
    state.rpcResult = [
      {
        outcome: "cancelled",
        refund_id: REFUND,
        refund_percent: 100,
        already_refunded: false,
        refunded_after_payout: false,
      },
    ];
    const result = await cancelBooking(null, cancelForm());
    expect(rpc).toHaveBeenCalledWith("admin_cancel_booking", {
      p_booking_id: BOOKING,
      p_initiator: "customer",
      p_reason: "Asked to cancel",
      p_full_refund: false,
      p_expected_percent: 100,
    });
    expect(requestRefund).toHaveBeenCalledWith(REFUND);
    expect(sendBookingEmails).toHaveBeenCalledWith(BOOKING, {
      confirmation: false,
      ops: false,
      refund: false,
      cancellation: true,
    });
    expect(captureServerEvent).toHaveBeenCalledWith(
      "cancellation_requested",
      { analyticsId: "ph-1", bookingId: BOOKING },
      { initiator: "customer", refund_percent: 100 },
    );
    expect(raiseAlert).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: true,
      data: {
        percent: 100,
        refund: "requested",
        alreadyRefunded: false,
        refundedAfterPayout: false,
      },
    });
  });

  it("asks for no refund when none was made, and alerts a refund after payout", async () => {
    state.rpcResult = [
      {
        outcome: "cancelled",
        refund_id: null,
        refund_percent: 0,
        already_refunded: false,
        refunded_after_payout: false,
      },
    ];
    await cancelBooking(null, cancelForm({ expectedPercent: "0" }));
    expect(requestRefund).not.toHaveBeenCalled();

    state.rpcResult = [
      {
        outcome: "cancelled",
        refund_id: REFUND,
        refund_percent: 100,
        already_refunded: false,
        refunded_after_payout: true,
      },
    ];
    await cancelBooking(null, cancelForm({ initiator: "agency" }));
    expect(raiseAlert).toHaveBeenCalledWith("Booking refunded after payout", {
      reference: "BK-7H3K9Q",
    });
    expect(sendOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "refunded_after_payout", reference: "BK-7H3K9Q" }),
      `${BOOKING}:refunded_after_payout`,
    );
  });

  it("reports a refund the provider has not accepted yet as failed (the recheck retries)", async () => {
    state.rpcResult = [
      {
        outcome: "cancelled",
        refund_id: REFUND,
        refund_percent: 100,
        already_refunded: false,
        refunded_after_payout: false,
      },
    ];
    requestRefund.mockResolvedValueOnce("failed" as never);
    const result = await cancelBooking(null, cancelForm());
    expect(result.ok && result.data.refund).toBe("failed");
  });

  it("returns outcome_changed with the new percent and does nothing after", async () => {
    state.rpcError = { code: "P0001", message: "outcome_changed", details: '{"percent":0}' };
    await expect(cancelBooking(null, cancelForm())).resolves.toEqual({
      ok: false,
      code: "outcome_changed",
      detail: { percent: 0 },
    });
    expect(requestRefund).not.toHaveBeenCalled();
    expect(sendBookingEmails).not.toHaveBeenCalled();
  });
});

describe("declineCancellationRequest (spec 0019 AC-14)", () => {
  const REQUEST = "c0000000-0000-4000-8000-000000000001";

  it("declines through the database function with the trimmed note", async () => {
    state.rpcResult = null;
    const result = await declineCancellationRequest(
      null,
      form({ requestId: REQUEST, note: "  The departure is tomorrow; we can't refund now.\r\n " }),
    );
    expect(rpc).toHaveBeenCalledWith("admin_decline_cancellation_request", {
      p_request_id: REQUEST,
      p_note: "The departure is tomorrow; we can't refund now.",
    });
    expect(result).toEqual({ ok: true, data: undefined });
  });

  it("refuses an empty or too long note, or a bad id, before the database", async () => {
    expect(await declineCancellationRequest(null, form({ requestId: REQUEST, note: " " }))).toEqual(
      {
        ok: false,
        code: "invalid_reason",
      },
    );
    expect(
      await declineCancellationRequest(null, form({ requestId: REQUEST, note: "x".repeat(501) })),
    ).toEqual({ ok: false, code: "invalid_reason" });
    expect(await declineCancellationRequest(null, form({ requestId: "nope", note: "No" }))).toEqual(
      { ok: false, code: "not_found" },
    );
    // A bidi override in the note (security review 2026-12-10).
    expect(
      await declineCancellationRequest(
        null,
        form({ requestId: REQUEST, note: `No${String.fromCodePoint(0x202e)}te` }),
      ),
    ).toEqual({ ok: false, code: "invalid_reason" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes on the database's refusal for a request no longer open", async () => {
    state.rpcError = { code: "P0001", message: "invalid_state" };
    expect(
      await declineCancellationRequest(null, form({ requestId: REQUEST, note: "No" })),
    ).toMatchObject({ ok: false, code: "invalid_state" });
  });
});
