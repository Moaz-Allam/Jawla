"use server";

import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { cookies, headers } from "next/headers";
import { platform } from "@/config/platform";
import { openBookingPage } from "@/lib/bookings/booking-page";
import { rawClientAddress } from "@/lib/bookings/client-address";
import { sendOpsAlert } from "@/lib/bookings/notifications";
import { consumeRateLimit } from "@/lib/bookings/rate-limit";
import { checkoutCookieName, viewCookieName } from "@/lib/bookings/tokens";
import { dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { captureServerEvent } from "@/lib/observability/server-analytics";
import { appOrigin } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { touristBookingAccess, touristUserId } from "@/lib/tourists/queries";
import { cairoDay } from "./format";
import { deleteReviewSchema, reviewSchema } from "./schemas";

// A traveller writes, edits, or deletes the review of a completed booking (spec 0022 AC-4; rule 9 as
// amended by the owner 2026-12-11). Access is checked exactly as the booking page checks it, failed
// token checks counted: the link (`link`) or the checkout cookie of the browser that booked
// (`browser`) goes to the token writer with the booking it opened; a signed in tourist passes the My
// bookings test under their own session, then the account writer checks it again in Postgres for
// their user id. Both writers are service role only, so every review passes here and alerts the
// team. The database decides the switch, the state, the windows, the text, and the 3 reviews a
// booking may have in all; writes per booking are rate limited once it opened (a link alone cannot
// loop, security review 2026-12-11). The alert and the event run after the commit, carry no text or
// name, and never undo the review.

export type ReviewVia = "link" | "browser" | "account";

export type ReviewState = { ok: true } | { ok: false; code: string } | null;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

type Access =
  | { kind: "token"; bookingId: string; via: "link" | "browser" }
  | { kind: "account"; userId: string };

/** The same three ways the booking page opens, in its order; null reads as no such booking. */
async function access(reference: string): Promise<Access | null> {
  const jar = await cookies();
  const opened = await openBookingPage(
    reference,
    {
      linkToken: jar.get(viewCookieName(reference))?.value ?? null,
      cookieToken: jar.get(checkoutCookieName(reference))?.value,
    },
    rawClientAddress(await headers()),
  );
  if (opened) {
    return {
      kind: "token",
      bookingId: opened.booking.id,
      via: opened.via === "cookie" ? "browser" : "link",
    };
  }
  const userId = await touristUserId();
  if (!userId || !(await touristBookingAccess(reference))) return null;
  return { kind: "account", userId };
}

type Saved = { review_id: string; booking_id: string; created: boolean };

export async function saveReview(_previous: ReviewState, formData: FormData): Promise<ReviewState> {
  const parsed = reviewSchema.safeParse({
    reference: text(formData, "reference"),
    rating: text(formData, "rating"),
    comment: text(formData, "comment"),
  });
  if (!parsed.success) {
    return { ok: false, code: parsed.error.issues[0]?.message ?? "invalid_comment" };
  }
  const { reference, rating, comment } = parsed.data;

  const who = await access(reference);
  if (!who) return { ok: false, code: "not_found" };
  if (!(await withinWriteLimit(reference))) return { ok: false, code: "rate_limited" };

  const result: { data: Saved[] | null; error: { code?: string; message?: string } | null } =
    who.kind === "token"
      ? await createAdminClient().schema("api").rpc("save_review_by_token", {
          p_booking_id: who.bookingId,
          p_via: who.via,
          p_rating: rating,
          p_comment: comment,
        })
      : await createAdminClient().schema("api").rpc("save_review_by_account", {
          p_user_id: who.userId,
          p_reference: reference,
          p_rating: rating,
          p_comment: comment,
        });

  if (result.error) {
    const known = dbError(result.error);
    if (known) return { ok: false, code: known.code };
    throw new Error(`saveReview failed (${result.error.code ?? "unknown"}).`);
  }
  const saved = result.data?.[0];
  if (!saved) throw new Error("saveReview: the writer returned no row.");

  const via: ReviewVia = who.kind === "token" ? who.via : "account";
  await afterWrite(reference, saved, via, rating);
  return { ok: true };
}

export async function deleteReview(
  _previous: ReviewState,
  formData: FormData,
): Promise<ReviewState> {
  const parsed = deleteReviewSchema.safeParse({ reference: text(formData, "reference") });
  if (!parsed.success) return { ok: false, code: "not_found" };
  const { reference } = parsed.data;

  const who = await access(reference);
  if (!who) return { ok: false, code: "not_found" };
  if (!(await withinWriteLimit(reference))) return { ok: false, code: "rate_limited" };

  const { error } =
    who.kind === "token"
      ? await createAdminClient().schema("api").rpc("delete_review_by_token", {
          p_booking_id: who.bookingId,
          p_via: who.via,
        })
      : await createAdminClient().schema("api").rpc("delete_review_by_account", {
          p_user_id: who.userId,
          p_reference: reference,
        });
  if (error) {
    const known = dbError(error);
    if (known) return { ok: false, code: known.code };
    throw new Error(`deleteReview failed (${error.code ?? "unknown"}).`);
  }

  const via: ReviewVia = who.kind === "token" ? who.via : "account";
  logger.info("review.deleted", { reference, via });
  revalidateReviews();
  await event("review_deleted", reference, null, { via });
  return { ok: true };
}

/** Counted only after the booking opened, so nobody else can use up a booking's writes. */
async function withinWriteLimit(reference: string): Promise<boolean> {
  const limit = await consumeRateLimit(
    createAdminClient(),
    `review:${reference}`,
    platform.reviewWriteRateLimit,
  );
  return limit.ok;
}

function revalidateReviews() {
  // Ratings show on listings, trip, agency, and comparison pages (trip pages are cached since
  // 2026-12-17); the portal and admin layouts hold the counts.
  revalidatePublicPages();
}

/**
 * AC-1 notifications: the team's alert for a new review (stars only) and for an edit (nothing but
 * the booking: an edit can turn harmless text into abuse; at most one a day per review, the key and
 * the email being the same all day), and the product event.
 */
async function afterWrite(reference: string, saved: Saved, via: ReviewVia, rating: number) {
  logger.info(saved.created ? "review.created" : "review.edited", { reference, via });
  revalidateReviews();
  try {
    await sendOpsAlert(
      {
        reason: saved.created ? "review_posted" : "review_edited",
        reference,
        detail: saved.created ? `${rating} ${rating === 1 ? "star" : "stars"}` : null,
        amount: null,
        adminUrl: `${appOrigin()}/admin/bookings/${reference}`,
      },
      saved.created
        ? `${saved.review_id}:review_posted`
        : `${saved.review_id}:review_edited:${cairoDay()}`,
    );
  } catch (error) {
    logger.error("review.alert_failed", {
      reference,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
  await event(saved.created ? "review_posted" : "review_edited", reference, saved.booking_id, {
    stars: rating,
    via,
  });
}

async function event(
  name: "review_posted" | "review_edited" | "review_deleted",
  reference: string,
  bookingId: string | null,
  properties: Record<string, string | number>,
) {
  try {
    const query = createAdminClient().from("bookings").select("id, analytics_id, locale");
    const { data } = await (
      bookingId ? query.eq("id", bookingId) : query.eq("reference", reference)
    ).maybeSingle();
    if (!data) return;
    await captureServerEvent(
      name,
      { analyticsId: data.analytics_id ?? null, bookingId: data.id },
      { ...properties, locale: data.locale },
    );
  } catch (error) {
    logger.warn("review.event_failed", {
      reference,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
