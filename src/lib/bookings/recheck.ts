import "server-only";
import { timingSafeEqual } from "node:crypto";
import { emailStatus } from "@/lib/email";
import { getPaymentProvider, PaymentProviderError } from "@/lib/payments";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { isDeployment } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendBookingEmails, sendOpsAlert, sendRecheckSummary } from "./notifications";
import { applyRefundResult, lookupAndApply, refundFailed, requestRefund } from "./payment-flow";
import {
  EMAIL_RETRY_DAYS,
  RECHECK_BATCH,
  RECHECK_FAILED_LOOKBACK_HOURS,
  RECHECK_FAILED_SECOND_LOOK_HOURS,
  RECHECK_PENDING_AGE_MINUTES,
  RECHECK_PENDING_REPEAT_HOURS,
  RECHECK_SCAN,
  REFUND_RETRY_AFTER_MINUTES,
  REFUND_RETRY_WINDOW_HOURS,
} from "./timing";

// The 10 minute recheck (spec 0004 AC-30), called by pg_cron through pg_net with CRON_SECRET. The
// safety net for lost webhooks and failed refund requests: asks XPay about payments still pending
// 35 minutes after creation and about payments we failed ourselves in the last 48 hours, about
// pending refunds, retries refund requests (list XPay's refunds first, same key, only within 24
// hours, else alert), sends emails not yet sent, and emails the team a summary when it changed
// anything. At most RECHECK_BATCH items of each kind, oldest first.
// Spec 0015: XPay forbids polling sessions, so a payment is looked up only when due
// (paymentLookupDue): a self failed one twice at most, a stale pending one once after its session
// ended and then every 6 hours.

type Env = Record<string, string | undefined>;

/** CRON_SECRET: required on deployments (throws on first use, AC-35); null locally means "refuse". */
export function cronSecret(env: Env = process.env): string | null {
  const value = env.CRON_SECRET;
  if (value) {
    if (value.length < 16) throw new Error("CRON_SECRET must be at least 16 characters.");
    return value;
  }
  if (isDeployment(env))
    throw new Error("Missing environment variable CRON_SECRET on a deployment.");
  return null;
}

/** `Authorization: Bearer <CRON_SECRET>`, compared in constant time. */
export function cronAuthorized(header: string | null, secret: string | null): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length));
  const expected = Buffer.from(secret);
  if (given.length !== expected.length) {
    timingSafeEqual(expected, expected);
    return false;
  }
  return timingSafeEqual(given, expected);
}

export type RecheckSummary = {
  payments_checked: number;
  payments_confirmed: number;
  payments_failed: number;
  refunds_started: number;
  refunds_requested: number;
  refunds_recorded: number;
  refunds_failed: number;
  refunds_stuck: number;
  emails_sent: number;
};

const minutesAgo = (now: Date, minutes: number) =>
  new Date(now.getTime() - minutes * 60_000).toISOString();

const HOUR_MS = 3_600_000;

export type LookupCandidate = {
  status: string;
  created_at: string;
  failed_at: string | null;
  last_checked_at: string | null;
};

/**
 * Spec 0015: whether the recheck should ask XPay about this payment now. XPay forbids polling
 * sessions, so a lookup happens only when it can say something new:
 * - PENDING (older than 35 minutes): once after its session ended, then every 6 hours.
 * - FAILED by us: on the first run after it failed, and once 24 hours after it failed.
 */
export function paymentLookupDue(payment: LookupCandidate, now: Date): boolean {
  const checked = payment.last_checked_at ? Date.parse(payment.last_checked_at) : null;
  if (payment.status === "PENDING") {
    const sessionEnded = Date.parse(payment.created_at) + RECHECK_PENDING_AGE_MINUTES * 60_000;
    if (checked === null || checked < sessionEnded) return true;
    return now.getTime() - checked >= RECHECK_PENDING_REPEAT_HOURS * HOUR_MS;
  }
  if (payment.status !== "FAILED" || !payment.failed_at) return false;
  const failed = Date.parse(payment.failed_at);
  if (checked === null || checked < failed) return true;
  const secondLook = failed + RECHECK_FAILED_SECOND_LOOK_HOURS * HOUR_MS;
  return now.getTime() >= secondLook && checked < secondLook;
}

function dueForLookup<T extends LookupCandidate & { id: string }>(rows: T[], now: Date): T[] {
  return rows.filter((row) => paymentLookupDue(row, now)).slice(0, RECHECK_BATCH);
}

export async function runRecheck(now: Date = new Date()): Promise<RecheckSummary> {
  const supabase = createAdminClient();
  const summary: RecheckSummary = {
    payments_checked: 0,
    payments_confirmed: 0,
    payments_failed: 0,
    refunds_started: 0,
    refunds_requested: 0,
    refunds_recorded: 0,
    refunds_failed: 0,
    refunds_stuck: 0,
    emails_sent: 0,
  };

  const count = (outcome: string) => {
    summary.payments_checked++;
    if (outcome === "confirmed") summary.payments_confirmed++;
    else if (outcome === "failed") summary.payments_failed++;
    else if (outcome === "refund_needed") summary.refunds_started++;
  };

  // Payments XPay should have answered by now (sessions live 30 minutes).
  const pending = await supabase
    .from("payments")
    .select("id, status, created_at, failed_at, last_checked_at")
    .eq("status", "PENDING")
    .not("provider_session_id", "is", null)
    .lt("created_at", minutesAgo(now, RECHECK_PENDING_AGE_MINUTES))
    .order("created_at")
    .limit(RECHECK_SCAN);
  if (pending.error)
    throw new Error(`recheck pending read failed (${pending.error.code ?? "unknown"}).`);
  // The lookup's claim stamps last_checked_at (spec 0015 AC-3).
  for (const payment of dueForLookup(pending.data, now)) count(await lookupAndApply(payment.id));

  // Payments we failed ourselves (no session shown, replaced, or cancelled by the tourist: each time
  // our side expired the session) that XPay may still have taken, for example a payment already in
  // flight when the session was expired, whose webhook was lost (G1 review 2026-10-11).
  const failed = await supabase
    .from("payments")
    .select("id, status, created_at, failed_at, last_checked_at")
    .eq("status", "FAILED")
    .in("failure_reason", ["provider_error", "replaced", "cancelled"])
    .not("provider_session_id", "is", null)
    .gte("failed_at", minutesAgo(now, RECHECK_FAILED_LOOKBACK_HOURS * 60))
    .order("failed_at")
    .limit(RECHECK_SCAN);
  if (failed.error)
    throw new Error(`recheck failed read failed (${failed.error.code ?? "unknown"}).`);
  for (const payment of dueForLookup(failed.data, now)) count(await lookupAndApply(payment.id));

  const provider = getPaymentProvider();

  // Refunds XPay accepted: did they complete?
  const accepted = await supabase
    .from("refunds")
    .select(
      "id, provider_refund_id, last_error_at, amount_piasters, currency, booking:bookings(reference), payment:payments(provider, provider_payment_id)",
    )
    .eq("status", "REFUND_PENDING")
    .not("provider_refund_id", "is", null)
    .order("created_at")
    .limit(RECHECK_BATCH);
  if (accepted.error)
    throw new Error(`recheck refunds read failed (${accepted.error.code ?? "unknown"}).`);
  for (const refund of accepted.data) {
    if (!refund.provider_refund_id || refund.payment?.provider !== provider.name) continue;
    try {
      const answer = await provider.getRefund(refund.provider_refund_id);
      if (answer.status === "succeeded") {
        const applied = await applyRefundResult({
          provider: provider.name,
          providerRefundId: refund.provider_refund_id,
          paymentIntentId: refund.payment.provider_payment_id,
          succeeded: true,
          event: null,
        });
        if (applied.outcome !== "noop") summary.refunds_recorded++;
      } else if (answer.status === "failed" && refund.last_error_at === null) {
        // Alert once; the mark (`last_error_at`) keeps later runs quiet until someone acts.
        summary.refunds_failed++;
        await supabase.schema("api").rpc("refund_request_failed", { p_refund_id: refund.id });
        await refundFailed(
          refund.id,
          refund.booking?.reference ?? refund.id,
          { amountPiasters: refund.amount_piasters, currency: refund.currency },
          "provider_failed",
        );
      }
    } catch (error) {
      logger.warn("recheck.refund_lookup_failed", {
        refundId: refund.id,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }

  // Refund requests that never reached XPay (failed, or a crash before the first request).
  const retryBefore = minutesAgo(now, REFUND_RETRY_AFTER_MINUTES);
  const unrequested = await supabase
    .from("refunds")
    .select(
      "id, requested_at, created_at, last_error_at, amount_piasters, currency, booking:bookings(reference), payment:payments(provider, provider_session_id, provider_payment_id)",
    )
    .eq("status", "REFUND_PENDING")
    .is("provider_refund_id", null)
    .or(`requested_at.lt.${retryBefore},and(requested_at.is.null,created_at.lt.${retryBefore})`)
    .order("created_at")
    .limit(RECHECK_BATCH);
  if (unrequested.error)
    throw new Error(`recheck retries read failed (${unrequested.error.code ?? "unknown"}).`);
  for (const refund of unrequested.data) {
    const reference = refund.booking?.reference ?? refund.id;
    const amount = { amountPiasters: refund.amount_piasters, currency: refund.currency };
    // No recorded request yet: a crash may still have sent one right after the refund was created,
    // so the 24 hour key window counts from then (G1 review 2026-10-11).
    const requestedAt = Date.parse(refund.requested_at ?? refund.created_at);
    if (now.getTime() - requestedAt > REFUND_RETRY_WINDOW_HOURS * 3_600_000) {
      // XPay forgot our key: another request could refund twice. A person takes over. Alert once:
      // the mark after the window keeps later runs quiet (review 2026-10-11).
      const windowEnd = requestedAt + REFUND_RETRY_WINDOW_HOURS * 3_600_000;
      const alerted = refund.last_error_at !== null && Date.parse(refund.last_error_at) > windowEnd;
      if (!alerted) {
        summary.refunds_stuck++;
        await supabase.schema("api").rpc("refund_request_failed", { p_refund_id: refund.id });
        raiseAlert("Refund stuck: refund by hand in the XPay dashboard", {
          reference,
          refundId: refund.id,
        });
        await sendOpsAlert(
          { reason: "refund_stuck", reference, detail: null, amount, adminUrl: null },
          `${refund.id}:refund_stuck`,
        );
      }
      continue;
    }
    try {
      // A request may have reached XPay before it failed or was recorded on our side: always look
      // before asking again.
      if (refund.payment?.provider_session_id && refund.payment.provider === provider.name) {
        // Only a refund for exactly what we refund (always the whole capture) can be ours; a
        // partial refund made by hand is left to the team.
        const existing = (await provider.listRefunds(refund.payment.provider_session_id)).filter(
          (r) =>
            r.status !== "failed" &&
            (r.amount === null || r.amount.amountPiasters === refund.amount_piasters),
        );
        if (existing[0]) {
          const applied = await applyRefundResult({
            provider: provider.name,
            providerRefundId: existing[0].refundId,
            paymentIntentId: refund.payment.provider_payment_id,
            succeeded: existing[0].status === "succeeded",
            event: null,
          });
          if (applied.outcome !== "noop") summary.refunds_recorded++;
          continue;
        }
      }
      const result = await requestRefund(refund.id);
      if (result === "requested") summary.refunds_requested++;
      else if (result === "failed") summary.refunds_failed++;
    } catch (error) {
      logger.warn("recheck.refund_retry_failed", {
        refundId: refund.id,
        error:
          error instanceof PaymentProviderError || error instanceof Error
            ? error.message
            : "unknown",
      });
    }
  }

  // Emails not yet sent for bookings confirmed or refunded in the last few days (AC-29), newest
  // first. Nothing while email is off (nothing could be marked sent, so the same rows would come back
  // every run), and the ops column only counts when the team's address is set.
  const email = emailStatus();
  if (email.on) {
    const since = minutesAgo(now, EMAIL_RETRY_DAYS * 24 * 60);
    const ops = email.ops ? ",ops_email_sent_at.is.null" : "";
    const confirmedUnsent = await supabase
      .from("bookings")
      .select("id")
      .eq("status", "CONFIRMED")
      .gte("confirmed_at", since)
      .or(`confirmation_email_sent_at.is.null${ops}`)
      .order("confirmed_at", { ascending: false })
      .limit(RECHECK_BATCH);
    const refundedUnsent = await supabase
      .from("bookings")
      .select("id")
      .eq("status", "ADMIN_CANCELLED")
      .eq("cancelled_by", "system")
      .gte("cancelled_at", since)
      .or(`refund_email_sent_at.is.null${ops}`)
      .order("cancelled_at", { ascending: false })
      .limit(RECHECK_BATCH);
    // Spec 0009 AC-13: cancellation emails of cancels made by an admin for the tourist, the agency,
    // or Leal.
    const cancelledUnsent = await supabase
      .from("bookings")
      .select("id")
      .in("status", ["CUSTOMER_CANCELLED", "AGENCY_CANCELLED", "ADMIN_CANCELLED"])
      .in("cancelled_by", ["customer", "agency", "admin"])
      .gte("cancelled_at", since)
      .is("cancellation_email_sent_at", null)
      .order("cancelled_at", { ascending: false })
      .limit(RECHECK_BATCH);
    // Spec 0033 AC-22: a booked custom trip whose agency was not told.
    const agencyUnsent = await supabase
      .from("bookings")
      .select("id, trip:trips!inner(status)")
      .eq("status", "CONFIRMED")
      .eq("trip.status", "private")
      .gte("confirmed_at", since)
      .is("agency_email_sent_at", null)
      .order("confirmed_at", { ascending: false })
      .limit(RECHECK_BATCH);
    for (const result of [confirmedUnsent, agencyUnsent, refundedUnsent, cancelledUnsent]) {
      if (result.error)
        throw new Error(`recheck emails read failed (${result.error.code ?? "unknown"}).`);
      for (const booking of result.data) summary.emails_sent += await sendBookingEmails(booking.id);
    }
  }

  const changes = {
    payments_confirmed: summary.payments_confirmed,
    payments_failed: summary.payments_failed,
    refunds_started: summary.refunds_started,
    refunds_requested: summary.refunds_requested,
    refunds_recorded: summary.refunds_recorded,
  };
  if (Object.values(changes).some((n) => n > 0)) {
    await sendRecheckSummary(changes, now.toISOString().slice(0, 16));
  }
  logger.info("recheck.done", summary);
  return summary;
}
