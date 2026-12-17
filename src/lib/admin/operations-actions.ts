"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { requestRefund } from "@/lib/bookings/payment-flow";
import { sendBookingEmails, sendOpsAlert } from "@/lib/bookings/notifications";
import { type DbError, type DbErrorDetail, dbError } from "@/lib/db/errors";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { captureServerEvent } from "@/lib/observability/server-analytics";
import {
  bookingNoteSchema,
  cancelBookingSchema,
  declineRequestSchema,
  settlementBatchSchema,
} from "./operations-schemas";

// Admin operations actions (spec 0009 API surface). Each runs requireAdmin first and writes with the
// admin's own session, so row level security, the guards, and the audit log name the admin (rule 7).
// Refusals return the database's code and detail (a reference, a percent). The cancel's provider call,
// email, alert, and event run after the commit: each failure is logged or alerted and never undoes
// the cancel (the recheck retries refunds and emails). Notes and reasons are never logged.

export type OpsResult<T = undefined> =
  { ok: true; data: T } | { ok: false; code: string; detail?: DbErrorDetail };

function refusal(
  error: DbError,
  operation: string,
): { ok: false; code: string; detail?: DbErrorDetail } {
  const known = dbError(error);
  if (known) return { ok: false, code: known.code, detail: known.detail };
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function revalidateOps() {
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
}

// ------------------------------------------------------------------------------- notes (AC-10)

export async function addBookingNote(_previous: unknown, formData: FormData): Promise<OpsResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = bookingNoteSchema.safeParse({
    bookingId: field(formData, "bookingId"),
    body: field(formData, "body"),
  });
  if (!parsed.success) return { ok: false, code: firstIssueCode(parsed.error) };

  const { error } = await guard.supabase
    .from("booking_notes")
    .insert({ booking_id: parsed.data.bookingId, body: parsed.data.body });
  if (error) {
    if (error.code === "23503") return { ok: false, code: "not_found" };
    return refusal(error, "addBookingNote");
  }
  revalidateOps();
  return { ok: true, data: undefined };
}

// ------------------------------------------------------------------------------- settlements (AC-8, AC-9)

/** A batch of one agency's settlements (the list page) or the one on a booking page. */
export async function updateSettlements(
  _previous: unknown,
  formData: FormData,
): Promise<OpsResult<{ count: number }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = settlementBatchSchema.safeParse({
    ids: formData.getAll("ids").filter((value): value is string => typeof value === "string"),
    action: field(formData, "action"),
    reference: field(formData, "reference"),
    paidOn: field(formData, "paidOn"),
    reason: field(formData, "reason"),
  });
  if (!parsed.success) return { ok: false, code: firstIssueCode(parsed.error) };
  const batch = parsed.data;

  const { data, error } = await guard.supabase.rpc("update_settlements", {
    p_ids: batch.ids,
    p_action: batch.action,
    p_reference: batch.reference ?? undefined,
    p_paid_on: batch.paidOn ?? undefined,
    p_reason: batch.reason ?? undefined,
  });
  if (error) return refusal(error, "updateSettlements");
  revalidateOps();
  return { ok: true, data: { count: data.length } };
}

// ------------------------------------------------------------------------------- cancel (AC-11 to AC-13)

export type CancelOutcome = {
  percent: number;
  /** `requested`: the provider accepted; `failed`: it did not yet (the recheck retries); `none`. */
  refund: "requested" | "failed" | "none";
  alreadyRefunded: boolean;
  refundedAfterPayout: boolean;
};

export async function cancelBooking(
  _previous: unknown,
  formData: FormData,
): Promise<OpsResult<CancelOutcome>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = cancelBookingSchema.safeParse({
    bookingId: field(formData, "bookingId"),
    initiator: field(formData, "initiator"),
    reason: field(formData, "reason"),
    fullRefund: field(formData, "fullRefund") || undefined,
    expectedPercent: field(formData, "expectedPercent"),
  });
  if (!parsed.success) return { ok: false, code: firstIssueCode(parsed.error) };
  const input = parsed.data;

  const { data, error } = await guard.supabase.schema("api").rpc("admin_cancel_booking", {
    p_booking_id: input.bookingId,
    p_initiator: input.initiator,
    p_reason: input.reason,
    p_full_refund: input.fullRefund,
    p_expected_percent: input.expectedPercent,
  });
  if (error) return refusal(error, "cancelBooking");
  const result = data[0];
  if (!result) throw new Error("cancelBooking returned no row.");

  // After the commit. Each step is on its own: a failure is logged and alerted (no personal data) and
  // never undoes the cancel or skips the next step; the recheck retries refunds and emails. Rule 8:
  // never "refunded" here, only a verified result says so.
  const { data: booking } = await guard.supabase
    .from("bookings")
    .select("reference, analytics_id")
    .eq("id", input.bookingId)
    .maybeSingle();
  const reference = booking?.reference ?? input.bookingId;
  const step = async (name: string, work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      raiseAlert("Admin cancel follow-up failed", {
        reference,
        step: name,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  };

  // First: nothing retries this alert, so it goes out before anything else can fail.
  if (result.refunded_after_payout) {
    await step("payout_alert", async () => {
      raiseAlert("Booking refunded after payout", { reference });
      await sendOpsAlert(
        { reason: "refunded_after_payout", reference, detail: null, amount: null, adminUrl: null },
        `${input.bookingId}:refunded_after_payout`,
      );
    });
  }

  let refund: CancelOutcome["refund"] = result.refund_id ? "failed" : "none";
  if (result.refund_id) {
    const refundId = result.refund_id;
    await step("refund", async () => {
      refund = (await requestRefund(refundId)) === "requested" ? "requested" : "failed";
    });
  }
  await step("email", () =>
    sendBookingEmails(input.bookingId, {
      confirmation: false,
      ops: false,
      refund: false,
      cancellation: true,
    }),
  );
  await step("event", () =>
    captureServerEvent(
      "cancellation_requested",
      { analyticsId: booking?.analytics_id ?? null, bookingId: input.bookingId },
      { initiator: input.initiator, refund_percent: result.refund_percent },
    ),
  );
  logger.info("booking.admin_cancelled", { reference, initiator: input.initiator, refund });

  revalidateOps();
  return {
    ok: true,
    data: {
      percent: result.refund_percent,
      refund,
      alreadyRefunded: result.already_refunded,
      refundedAfterPayout: result.refunded_after_payout,
    },
  };
}

// ------------------------------------------------------------------------------- requests (spec 0019 AC-14)

/**
 * Declines a tourist's open cancellation request with a note the tourist sees on the booking page.
 * Confirming a request is the cancel above with the customer as initiator; the database then marks
 * the request approved in the same transaction.
 */
export async function declineCancellationRequest(
  _previous: unknown,
  formData: FormData,
): Promise<OpsResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = declineRequestSchema.safeParse({
    requestId: field(formData, "requestId"),
    note: field(formData, "note"),
  });
  if (!parsed.success) return { ok: false, code: firstIssueCode(parsed.error) };

  const { error } = await guard.supabase.schema("api").rpc("admin_decline_cancellation_request", {
    p_request_id: parsed.data.requestId,
    p_note: parsed.data.note,
  });
  if (error) return refusal(error, "declineCancellationRequest");
  revalidateOps();
  return { ok: true, data: undefined };
}
