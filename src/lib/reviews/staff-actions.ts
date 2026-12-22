"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { fail } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin, requireStaff } from "@/lib/auth/session";
import { sendOpsAlert } from "@/lib/bookings/notifications";
import { type DbError, dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { captureServerEvent } from "@/lib/observability/server-analytics";
import { appOrigin } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { cairoDay } from "./format";
import { hideSchema, replySchema, reviewIdSchema } from "./schemas";

// Spec 0022 AC-10, AC-11: the agency's one reply per review, and an admin hiding or restoring a
// review or a reply (with a reason the traveller sees), and the reviews switch. Each runs with the
// staff member's own session: the `api` functions check the agency (or the admin's second step) and
// audit in the same transaction (rule 7). Review and reply text is never logged.

export type ReviewStaffResult = { ok: true } | { ok: false; code: string };

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const known = dbError(error);
  if (known) return { ok: false, code: known.code };
  if (error.code === "42501") return { ok: false, code: "forbidden" };
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function revalidateReviews() {
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
}

/** Analytics without a booking: the review id is the distinct id, with person processing off. */
async function staffEvent(name: "review_hidden" | "review_reply_posted", reviewId: string) {
  await captureServerEvent(name, { analyticsId: null, bookingId: reviewId });
}

// ------------------------------------------------------------------------------ agency (AC-10)

export async function saveReviewReply(
  _previous: ReviewStaffResult | null,
  formData: FormData,
): Promise<ReviewStaffResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = replySchema.safeParse({
    reviewId: field(formData, "reviewId"),
    body: field(formData, "body"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { error } = await guard.supabase.schema("api").rpc("save_review_reply", {
    p_review_id: parsed.data.reviewId,
    p_body: parsed.data.body,
  });
  if (error) return refusal(error, "saveReviewReply");
  logger.info("review_reply.saved", { reviewId: parsed.data.reviewId });
  revalidateReviews();
  await replyAlert(parsed.data.reviewId);
  await staffEvent("review_reply_posted", parsed.data.reviewId);
  return { ok: true };
}

/**
 * The team hears of every reply (security review 2026-12-11): replies show at once, and an agency's
 * own contact details must never be public (rule 3), whatever gets past the text rules. At most one
 * email a day per review; the booking comes from a service role read, never from the agency's call.
 */
async function replyAlert(reviewId: string) {
  try {
    const { data: reference, error } = await createAdminClient()
      .schema("api")
      .rpc("review_booking_reference", { p_review_id: reviewId });
    if (error || !reference) throw new Error(`reference lookup failed (${error?.code ?? "none"})`);
    await sendOpsAlert(
      {
        reason: "review_reply_saved",
        reference,
        detail: null,
        amount: null,
        adminUrl: `${appOrigin()}/admin/bookings/${reference}`,
      },
      `${reviewId}:review_reply_saved:${cairoDay()}`,
    );
  } catch (err) {
    logger.error("review_reply.alert_failed", {
      reviewId,
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

export async function deleteReviewReply(
  _previous: ReviewStaffResult | null,
  formData: FormData,
): Promise<ReviewStaffResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = reviewIdSchema.safeParse({ reviewId: field(formData, "reviewId") });
  if (!parsed.success) return fail("not_found");

  const { error } = await guard.supabase
    .schema("api")
    .rpc("delete_review_reply", { p_review_id: parsed.data.reviewId });
  if (error) return refusal(error, "deleteReviewReply");
  logger.info("review_reply.deleted", { reviewId: parsed.data.reviewId });
  revalidateReviews();
  return { ok: true };
}

// ------------------------------------------------------------------------------- admin (AC-11)

export async function hideReview(
  _previous: ReviewStaffResult | null,
  formData: FormData,
): Promise<ReviewStaffResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = hideSchema.safeParse({
    reviewId: field(formData, "reviewId"),
    reason: field(formData, "reason"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const target = field(formData, "target") === "reply" ? "reply" : "review";

  const { error } =
    target === "reply"
      ? await guard.supabase.schema("api").rpc("admin_hide_review_reply", {
          p_review_id: parsed.data.reviewId,
          p_reason: parsed.data.reason,
        })
      : await guard.supabase.schema("api").rpc("admin_hide_review", {
          p_review_id: parsed.data.reviewId,
          p_reason: parsed.data.reason,
        });
  if (error) return refusal(error, "hideReview");
  logger.info(target === "reply" ? "review_reply.hidden" : "review.hidden", {
    reviewId: parsed.data.reviewId,
  });
  revalidateReviews();
  if (target === "review") await staffEvent("review_hidden", parsed.data.reviewId);
  return { ok: true };
}

export async function restoreReview(
  _previous: ReviewStaffResult | null,
  formData: FormData,
): Promise<ReviewStaffResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = reviewIdSchema.safeParse({ reviewId: field(formData, "reviewId") });
  if (!parsed.success) return fail("not_found");
  const target = field(formData, "target") === "reply" ? "reply" : "review";

  const { error } =
    target === "reply"
      ? await guard.supabase
          .schema("api")
          .rpc("admin_restore_review_reply", { p_review_id: parsed.data.reviewId })
      : await guard.supabase
          .schema("api")
          .rpc("admin_restore_review", { p_review_id: parsed.data.reviewId });
  if (error) return refusal(error, "restoreReview");
  logger.info(target === "reply" ? "review_reply.restored" : "review.restored", {
    reviewId: parsed.data.reviewId,
  });
  revalidateReviews();
  return { ok: true };
}

/** AC-11: the Settings switch. The guard and RLS keep it to admins; the trigger audits it. */
export async function setReviewsEnabled(
  _previous: ReviewStaffResult | null,
  formData: FormData,
): Promise<ReviewStaffResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const value = field(formData, "enabled");
  if (value !== "true" && value !== "false") return fail("invalid_input");

  const { data, error } = await guard.supabase
    .from("site_settings")
    .update({ reviews_enabled: value === "true" })
    .eq("id", true)
    .select("reviews_enabled");
  if (error) return refusal(error, "setReviewsEnabled");
  if (!data || data.length !== 1) return fail("forbidden");
  logger.info("site_settings.reviews_enabled", { enabled: value === "true" });
  revalidateReviews();
  return { ok: true };
}
