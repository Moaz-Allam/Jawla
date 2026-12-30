import "server-only";
import {
  type CheckoutLookup,
  getPaymentProvider,
  type PaymentEvent,
  PaymentProviderError,
  type ProviderName,
} from "@/lib/payments";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { captureServerEvent } from "@/lib/observability/server-analytics";
import { createAdminClient } from "@/lib/supabase/admin";
import { keepPaidCard } from "@/lib/tourists/saved-cards";
import { finishCustomTrip } from "@/lib/custom-trips/finish";
import {
  type EmailsDue,
  sendBookingEmails,
  sendDuplicateRefundNotice,
  sendOpsAlert,
} from "./notifications";
import { isOpenPayment } from "./status";
import { LOOKUP_MIN_INTERVAL_SECONDS } from "./timing";
import { revalidateTripPages } from "@/lib/cache/public-pages";

// The payment flow on the server (spec 0004 slice 05). Every state change goes through one
// `api.*` function in one transaction, and only from a verified source: a signed webhook or a lookup
// made with our secret key (AC-22). The browser's return proves nothing. Work that talks to the
// outside world (refund requests, emails, analytics) runs after the database committed, and a
// failure there never undoes the database: the next delivery, return page check, or recheck retries.

type FailureReason = "cancelled" | "expired" | "provider_failed" | "replaced";

/** The generated types mark every function argument non null; these may be null by design. */
function nullable<T>(value: T | null): T {
  return value as T;
}

export type PaymentResult = {
  provider: ProviderName;
  sessionId: string;
  paymentIdFromMetadata: string | null;
  paid: boolean;
  failedReason: FailureReason | null;
  captured: { amountPiasters: number; currency: string } | null;
  paymentIntentId: string | null;
  event: { id: string; type: string; livemode: boolean } | null;
};

export type AppliedResult = {
  outcome: "confirmed" | "failed" | "refund_needed" | "noop";
  bookingId: string;
  paymentId: string;
  refundId: string | null;
  reason: string | null;
  newlyConfirmed: boolean;
  tripHidden: boolean;
  emails: EmailsDue;
};

/** Thrown for `payment_not_found`: nothing was recorded, so a later delivery is processed. */
export class PaymentNotFoundError extends Error {
  constructor() {
    super("No payment matches this result.");
    this.name = "PaymentNotFoundError";
  }
}

/** AC-22 to AC-26 in one database transaction. Throws on a database failure. */
export async function applyPaymentResult(input: PaymentResult): Promise<AppliedResult> {
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("apply_payment_result", {
      p_provider: input.provider,
      p_session_id: input.sessionId,
      p_payment_id: nullable(input.paymentIdFromMetadata),
      p_paid: input.paid,
      p_failed_reason: nullable(input.failedReason),
      p_amount_piasters: nullable(input.captured?.amountPiasters ?? null),
      p_currency: nullable(input.captured?.currency ?? null),
      p_payment_intent_id: nullable(input.paymentIntentId),
      p_event_id: nullable(input.event?.id ?? null),
      p_event_type: nullable(input.event?.type ?? null),
      p_livemode: nullable(input.event?.livemode ?? null),
    });
  if (error) {
    if (error.code === "P0001" && error.message === "payment_not_found")
      throw new PaymentNotFoundError();
    throw new Error(`apply_payment_result failed (${error.code ?? "unknown"}).`);
  }
  const row = data[0];
  if (!row) throw new Error("apply_payment_result returned no row.");
  // Seats left changed (or the trip was hidden): cached trip pages rebuild on their next visit.
  if (row.newly_confirmed || row.trip_hidden) revalidateTripPages();
  return {
    outcome: row.outcome as AppliedResult["outcome"],
    bookingId: row.booking_id,
    paymentId: row.payment_id,
    refundId: row.refund_id,
    reason: row.reason,
    newlyConfirmed: row.newly_confirmed,
    tripHidden: row.trip_hidden,
    emails: {
      confirmation: row.email_confirmation_due,
      ops: row.email_ops_due,
      refund: row.email_refund_due,
    },
  };
}

/** A lookup turned into a result: paid, failed (the session expired), or nothing to apply yet. */
function fromLookup(
  provider: ProviderName,
  lookup: CheckoutLookup,
  failedReason: FailureReason,
): PaymentResult | null {
  const base = {
    provider,
    sessionId: lookup.sessionId,
    paymentIdFromMetadata: lookup.paymentIdFromMetadata,
    paymentIntentId: lookup.paymentIntentId,
    event: null,
  };
  if (lookup.paid) {
    // A lookup that cannot show the paid amount never confirms (AC-22).
    if (!lookup.captured) return null;
    return { ...base, paid: true, failedReason: null, captured: lookup.captured };
  }
  if (lookup.status === "expired") return { ...base, paid: false, failedReason, captured: null };
  return null;
}

async function alertPaidWithoutAmount(sessionId: string, bookingId: string | null) {
  raiseAlert("Paid session without an amount: not confirmed", { sessionId, bookingId });
  const reference = bookingId ? await bookingReference(bookingId) : null;
  await sendOpsAlert(
    {
      reason: "paid_without_amount",
      reference: reference ?? sessionId,
      detail: null,
      amount: null,
      adminUrl: null,
    },
    `${sessionId}:paid_without_amount`,
  );
}

async function bookingReference(bookingId: string): Promise<string | null> {
  const { data } = await createAdminClient()
    .from("bookings")
    .select("reference")
    .eq("id", bookingId)
    .maybeSingle();
  return data?.reference ?? null;
}

/**
 * After a result committed: request a refund it created (or one never requested), alert on an amount
 * mismatch, send the server events of a new confirmation, and send the emails still due. Never throws.
 */
export async function afterPaymentResult(result: AppliedResult): Promise<void> {
  try {
    if (result.refundId) await requestRefund(result.refundId);

    if (result.outcome === "refund_needed") {
      const reference = await bookingReference(result.bookingId);
      if (result.reason === "amount_mismatch") {
        raiseAlert("Paid amount differs from the booking: refunding", {
          reference,
          paymentId: result.paymentId,
        });
      }
      if (result.reason === "duplicate_payment" && result.refundId) {
        // The booking stays confirmed, so no booking column tracks this alert.
        await sendOpsAlert(
          {
            reason: "refund_started",
            reference: reference ?? result.bookingId,
            detail: "duplicate_payment",
            amount: await refundAmount(result.refundId),
            adminUrl: null,
          },
          `${result.refundId}:refund_started`,
        );
        // The tourist who paid twice is told too; the booking stays confirmed.
        await sendDuplicateRefundNotice(result.bookingId, result.refundId);
      }
    }

    if (result.newlyConfirmed) await confirmationEvents(result.bookingId);
    await sendBookingEmails(result.bookingId, result.emails);
    // Spec 0033 AC-17: a booked custom trip closes its request and takes the other offers away.
    if (result.newlyConfirmed) await finishCustomTrip(result.bookingId);
    // Spec 0029, last on purpose: nothing about a saved card delays or loses a booking email.
    if (result.newlyConfirmed) await keepPaidCard(result.paymentId);
  } catch (error) {
    logger.error("payment.after_result_failed", {
      bookingId: result.bookingId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

async function refundAmount(refundId: string) {
  const { data } = await createAdminClient()
    .from("refunds")
    .select("amount_piasters, currency")
    .eq("id", refundId)
    .maybeSingle();
  return data ? { amountPiasters: data.amount_piasters, currency: data.currency } : null;
}

/** AC-33: `payment_succeeded` and `booking_confirmed` under the tourist's anonymous id. */
async function confirmationEvents(bookingId: string) {
  const { data } = await createAdminClient()
    .from("bookings")
    .select(
      "reference, trip_id, departure_id, adults, children, total_piasters, analytics_id, trip:trips(status)",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!data) return;
  const who = { analyticsId: data.analytics_id, bookingId };
  const properties = {
    booking_reference: data.reference,
    trip_id: data.trip_id,
    departure_id: data.departure_id,
    adults: data.adults,
    children: data.children,
    total_piasters: data.total_piasters,
  };
  await captureServerEvent("payment_succeeded", who, properties);
  await captureServerEvent("booking_confirmed", who, properties);
  // Spec 0033: that a custom trip was booked, and for how many; nothing that leads to it.
  if (data.trip?.status === "private") {
    await captureServerEvent("custom_offer_booked", who, {
      adults: data.adults,
      children: data.children,
    });
  }
}

// ------------------------------------------------------------------------------------- refunds

/**
 * AC-24: asks the provider to refund exactly what was captured, with our refund id as the
 * idempotency key. A failure records the attempt (its first time starts the 24 hour key window) and
 * alerts; the recheck retries. Never throws.
 */
export async function requestRefund(refundId: string): Promise<"requested" | "failed" | "skipped"> {
  const supabase = createAdminClient();
  const { data: refund, error } = await supabase
    .from("refunds")
    .select(
      "id, status, provider_refund_id, last_error_at, amount_piasters, currency, booking:bookings(reference), payment:payments(provider, provider_payment_id)",
    )
    .eq("id", refundId)
    .maybeSingle();
  if (error || !refund || !refund.payment) {
    logger.error("refund.read_failed", { refundId });
    return "failed";
  }
  if (refund.status !== "REFUND_PENDING" || refund.provider_refund_id) return "skipped";
  const reference = refund.booking?.reference ?? refundId;
  const amount = { amountPiasters: refund.amount_piasters, currency: refund.currency };
  // Alert on the first failure only: the recheck retries every 10 minutes for 24 hours, and the team
  // needs one alert per refund, not one per retry (review 2026-10-11).
  const firstFailure = refund.last_error_at === null;
  const markFailed = async (detail: string) => {
    const marked = await supabase
      .schema("api")
      .rpc("refund_request_failed", { p_refund_id: refund.id });
    if (marked.error) {
      logger.error("refund.mark_failed_failed", {
        refundId: refund.id,
        code: marked.error.code ?? "unknown",
      });
    }
    if (firstFailure) await refundFailed(refund.id, reference, amount, detail);
    else logger.warn("refund.request_failed_again", { reference, refundId: refund.id, detail });
  };

  const paymentIntentId = refund.payment.provider_payment_id;
  try {
    // Inside the try: a provider misconfiguration is a failed request (recorded, retried), never a
    // throw after the caller's commit (security review 11).
    const provider = getPaymentProvider();
    if (refund.payment.provider !== provider.name || !paymentIntentId) {
      throw new PaymentProviderError("No payment intent to refund with the active provider.");
    }
    const answer = await provider.refund({
      paymentIntentId,
      amountPiasters: refund.amount_piasters,
      idempotencyKey: refund.id,
    });
    const recorded = await supabase
      .schema("api")
      .rpc("refund_requested", { p_refund_id: refund.id, p_provider_refund_id: answer.refundId });
    if (recorded.error)
      throw new Error(`refund_requested failed (${recorded.error.code ?? "unknown"}).`);
    if (answer.status === "succeeded") {
      await applyRefundResult({
        provider: provider.name,
        providerRefundId: answer.refundId,
        paymentIntentId,
        succeeded: true,
        event: null,
      });
    } else if (answer.status === "failed") {
      await markFailed("provider_failed");
    }
    logger.info("refund.requested", { reference, refundId: refund.id });
    return "requested";
  } catch (error) {
    const detail =
      error instanceof PaymentProviderError
        ? (error.code ?? String(error.status ?? "unreachable"))
        : "error";
    await markFailed(detail);
    return "failed";
  }
}

/** Sentry alert and an ops email asking for a manual refund if it keeps failing (AC-24). */
export async function refundFailed(
  refundId: string,
  reference: string,
  amount: { amountPiasters: number; currency: string } | null,
  detail: string,
) {
  raiseAlert("Refund request failed", { reference, refundId, detail });
  await sendOpsAlert(
    { reason: "refund_failed", reference, detail, amount, adminUrl: null },
    `${refundId}:refund_failed`,
  );
}

/** AC-24: a verified refund result (event or lookup), matched by refund id or payment intent. */
export async function applyRefundResult(input: {
  provider: ProviderName;
  providerRefundId: string | null;
  paymentIntentId: string | null;
  succeeded: boolean;
  event: { id: string; type: string; livemode: boolean } | null;
}): Promise<{ outcome: string; bookingId: string | null }> {
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("apply_refund_result", {
      p_provider: input.provider,
      p_provider_refund_id: nullable(input.providerRefundId),
      p_payment_intent_id: nullable(input.paymentIntentId),
      p_succeeded: input.succeeded,
      p_event_id: nullable(input.event?.id ?? null),
      p_event_type: nullable(input.event?.type ?? null),
      p_livemode: nullable(input.event?.livemode ?? null),
    });
  if (error) {
    if (error.code === "P0001" && error.message === "payment_not_found")
      throw new PaymentNotFoundError();
    throw new Error(`apply_refund_result failed (${error.code ?? "unknown"}).`);
  }
  const outcome = data[0]?.outcome ?? "noop";
  const bookingId = data[0]?.booking_id ?? null;
  if (bookingId && outcome !== "noop") await alertRefundAfterPayout(bookingId);
  return { outcome, bookingId };
}

/**
 * Spec 0009 AC-7: a refund adopted here (an XPay dashboard refund, or ours confirmed) after the
 * agency was already paid keeps the settlement Settled with `booking_refunded_at`; the team recovers
 * the money by hand. The ops email is sent once per booking (its idempotency key); reference only.
 */
async function alertRefundAfterPayout(bookingId: string): Promise<void> {
  const { data } = await createAdminClient()
    .from("settlements")
    .select("status, booking_refunded_at, booking:bookings(reference)")
    .eq("booking_id", bookingId)
    .maybeSingle();
  if (!data?.booking_refunded_at || (data.status !== "PROCESSING" && data.status !== "SETTLED")) {
    return;
  }
  const reference = data.booking?.reference ?? bookingId;
  raiseAlert("Booking refunded after payout", { reference });
  await sendOpsAlert(
    { reason: "refunded_after_payout", reference, detail: null, amount: null, adminUrl: null },
    `${bookingId}:refunded_after_payout`,
  );
}

/**
 * A refund for less than the payment captured. We only ever refund in full, so such a refund was made
 * by hand (a partial refund in the dashboard) and must not be recorded as the full refund (rule 5).
 */
async function isPartialRefund(
  provider: ProviderName,
  paymentIntentId: string,
  amount: { amountPiasters: number; currency: string },
): Promise<boolean> {
  const { data } = await createAdminClient()
    .from("payments")
    .select("paid_amount_piasters, paid_currency")
    .eq("provider", provider)
    .eq("provider_payment_id", paymentIntentId)
    .maybeSingle();
  if (!data?.paid_amount_piasters) return false;
  return (
    amount.currency !== data.paid_currency || amount.amountPiasters < data.paid_amount_piasters
  );
}

// ------------------------------------------------------------------------------------- events

/**
 * A verified provider event (webhook). Database work happens here; the returned function does the
 * outside work after the response (`after()`), so the provider gets its answer quickly. Throws when
 * the event cannot be applied (the route answers 500 and the provider delivers it again).
 */
export async function handlePaymentEvent(
  provider: ProviderName,
  event: PaymentEvent,
): Promise<(() => Promise<void>) | null> {
  const meta = { id: event.eventId, type: event.eventType, livemode: event.livemode };
  switch (event.kind) {
    case "checkout_paid": {
      let captured = event.captured;
      if (!captured) {
        // The event shows no amount: ask XPay directly before deciding anything.
        captured = (await getPaymentProvider().getCheckout(event.sessionId)).captured;
        if (!captured) {
          await alertPaidWithoutAmount(event.sessionId, null);
          throw new Error("Paid event without an amount.");
        }
      }
      const result = await applyPaymentResult({
        provider,
        sessionId: event.sessionId,
        paymentIdFromMetadata: event.paymentIdFromMetadata,
        paid: true,
        failedReason: null,
        captured,
        paymentIntentId: event.paymentIntentId,
        event: meta,
      });
      return () => afterPaymentResult(result);
    }
    case "checkout_failed": {
      const result = await applyPaymentResult({
        provider,
        sessionId: event.sessionId,
        paymentIdFromMetadata: event.paymentIdFromMetadata,
        paid: false,
        failedReason: event.reason,
        captured: null,
        paymentIntentId: null,
        event: meta,
      });
      return () => afterPaymentResult(result);
    }
    case "refund_succeeded":
    case "refund_created":
      if (event.amount && (await isPartialRefund(provider, event.paymentIntentId, event.amount))) {
        raiseAlert("Partial refund made outside the app: not recorded", {
          provider,
          refundId: event.refundId,
          amountPiasters: event.amount.amountPiasters,
        });
        return null;
      }
      await applyRefundResult({
        provider,
        providerRefundId: event.refundId,
        paymentIntentId: event.paymentIntentId,
        succeeded: event.kind === "refund_succeeded",
        event: meta,
      });
      return null;
    case "refund_failed":
      raiseAlert("Provider reported a failed refund", { refundId: event.refundId });
      return null;
    case "ignored":
      return null;
  }
}

// ------------------------------------------------------------------------------------- lookups

export type SettleOutcome = "none" | "failed" | "paid" | "unavailable";

/**
 * Settles the booking's open payment before a new attempt or a cancel (AC-16, AC-21, AC-25): expire
 * the session, ask XPay for it, apply the answer. `paid` means the money arrived (the booking is now
 * confirmed or refunded); `unavailable` means XPay could not be asked, so nothing may proceed.
 */
export async function settleOpenPayment(
  bookingId: string,
  reason: "replaced" | "cancelled",
): Promise<SettleOutcome> {
  const { data: open, error } = await createAdminClient()
    .from("payments")
    .select("id, status, provider, provider_session_id, created_at")
    .eq("booking_id", bookingId)
    .in("status", ["CREATED", "PENDING"])
    .maybeSingle();
  if (error) throw new Error(`settleOpenPayment read failed (${error.code ?? "unknown"}).`);
  if (!open) return "none";
  if (!open.provider_session_id) {
    // CREATED without a session and still young: another request is creating it right now.
    if (isOpenPayment({ status: open.status, createdAt: open.created_at })) return "unavailable";
    // Left by a crash between creating it and its session (AC-21): the tourist never saw a payment
    // page, so it fails as provider_error and the booking returns to its hold.
    const { error: failError } = await createAdminClient()
      .schema("api")
      .rpc("checkout_payment_failed", { p_payment_id: open.id, p_reason: "provider_error" });
    if (failError)
      throw new Error(`checkout_payment_failed failed (${failError.code ?? "unknown"}).`);
    logger.warn("payment.stale_created_failed", { paymentId: open.id });
    return "failed";
  }

  const provider = getPaymentProvider();
  if (open.provider !== provider.name) return "unavailable";
  let lookup: CheckoutLookup;
  let expiredByUs = false;
  try {
    expiredByUs = (await provider.expireCheckout(open.provider_session_id)).expired;
    lookup = await provider.getCheckout(open.provider_session_id);
  } catch (error) {
    logger.warn("payment.settle_unavailable", {
      paymentId: open.id,
      error: error instanceof Error ? error.message : "unknown",
    });
    return "unavailable";
  }

  if (lookup.paid && !lookup.captured) {
    await alertPaidWithoutAmount(lookup.sessionId, bookingId);
    return "unavailable";
  }
  const result = fromLookup(provider.name, lookup, expiredByUs ? reason : "expired");
  if (!result) return "unavailable";
  const applied = await applyPaymentResult(result);
  await afterPaymentResult(applied);
  return result.paid ? "paid" : "failed";
}

/**
 * AC-27 and AC-30: asks the provider about one payment and applies the answer through the same path
 * as a webhook. Throttled per payment (at most every LOOKUP_MIN_INTERVAL_SECONDS, whoever asks).
 * Returns the outcome, or `skipped` when throttled or there is nothing to ask. Never throws.
 */
export async function lookupAndApply(
  paymentId: string,
  options: { throttle?: boolean } = {},
): Promise<"confirmed" | "failed" | "refund_needed" | "noop" | "skipped"> {
  const supabase = createAdminClient();
  try {
    if (options.throttle !== false) {
      const claim = await supabase.schema("api").rpc("checkout_claim_lookup", {
        p_payment_id: paymentId,
        p_min_interval_seconds: LOOKUP_MIN_INTERVAL_SECONDS,
      });
      if (claim.error)
        throw new Error(`checkout_claim_lookup failed (${claim.error.code ?? "unknown"}).`);
      if (!claim.data) return "skipped";
    }
    const { data: payment } = await supabase
      .from("payments")
      .select("id, booking_id, status, provider, provider_session_id")
      .eq("id", paymentId)
      .maybeSingle();
    if (!payment?.provider_session_id) return "skipped";
    const provider = getPaymentProvider();
    if (payment.provider !== provider.name) return "skipped";

    const lookup = await provider.getCheckout(payment.provider_session_id);
    if (lookup.paid && !lookup.captured) {
      await alertPaidWithoutAmount(lookup.sessionId, payment.booking_id);
      return "noop";
    }
    const result = fromLookup(provider.name, lookup, "expired");
    if (!result) return "noop";
    const applied = await applyPaymentResult(result);
    await afterPaymentResult(applied);
    return applied.outcome;
  } catch (error) {
    logger.warn("payment.lookup_failed", {
      paymentId,
      error: error instanceof Error ? error.message : "unknown",
    });
    return "skipped";
  }
}
