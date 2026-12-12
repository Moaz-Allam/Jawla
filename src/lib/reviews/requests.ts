import "server-only";
import { bookingLinkUrl } from "@/lib/bookings/links";
import { reviewRequestEmail, sendEmail } from "@/lib/email";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";

// Spec 0022 AC-5: the one "How was your trip?" email per completed booking, sent by
// `/api/cron/review-requests` (pg_cron hourly at minute 40). `api.due_review_requests` lists only
// completed bookings inside the 90 days, with an email, no review, and no request yet, and nothing
// while reviews are off. A booking is marked only after the email was accepted, under the key
// `<booking id>:review_request`, so a retry within a day never sends twice; a failure is logged and
// retried the next hour. Never logs an email address.

export const REVIEW_REQUESTS_PER_RUN = 50;

export type ReviewRequestSummary = { sent: number; failed: number; skipped: boolean };

export async function runReviewRequests(
  limit: number = REVIEW_REQUESTS_PER_RUN,
): Promise<ReviewRequestSummary> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .schema("api")
    .rpc("due_review_requests", { p_limit: limit });
  if (error) throw new Error(`due_review_requests failed (${error.code ?? "unknown"}).`);

  const summary: ReviewRequestSummary = { sent: 0, failed: 0, skipped: false };
  for (const row of data ?? []) {
    const locale = row.locale === "ar" ? "ar" : "en";
    const reviewUrl = `${bookingLinkUrl({
      id: row.booking_id,
      tokenVersion: row.token_version,
      reference: row.reference,
      locale,
    })}#review`;
    try {
      const result = await sendEmail({
        to: row.lead_email,
        email: reviewRequestEmail({
          locale,
          reference: row.reference,
          tripTitle: (locale === "ar" && row.trip_title_ar) || row.trip_title,
          reviewUrl,
        }),
        idempotencyKey: `${row.booking_id}:review_request`,
        kind: "review_request",
      });
      if (result.status === "skipped") {
        // Email is off here: nothing is marked, so every booking is asked once email is on.
        summary.skipped = true;
        break;
      }
      const marked = await supabase
        .schema("api")
        .rpc("mark_review_request_sent", { p_booking_id: row.booking_id });
      if (marked.error) throw new Error(`mark failed (${marked.error.code ?? "unknown"}).`);
      summary.sent += 1;
    } catch (failure) {
      summary.failed += 1;
      logger.error("review.request_email_failed", {
        reference: row.reference,
        error: failure instanceof Error ? failure.message : "unknown",
      });
    }
  }
  if (summary.sent || summary.failed) logger.info("review.requests_run", summary);
  return summary;
}
