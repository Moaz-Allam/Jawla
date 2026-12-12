import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";

// Spec 0022 reads. Every read goes through an `api` function (there are no table grants): the public
// ones show published reviews only, and nothing at all while the reviews switch is off. The booking
// page's read runs with the service role after the page opened the booking (rule 9); the portal and
// admin reads run under the staff member's own session, which the functions check.

type Client = SupabaseClient<Database>;

export type Rating = { average: number; count: number };

export const TRIP_REVIEWS_PAGE = 10;
export const AGENCY_REVIEWS_PAGE = 6;
export const PORTAL_REVIEWS_PAGE = 20;

export type PublicReview = {
  id: string;
  rating: number;
  comment: string;
  /** "Mona H."; null shows "Verified traveller". */
  reviewerName: string | null;
  /** The first day of the departure month (Egypt time), "YYYY-MM-DD". */
  tripMonth: string;
  /** The language it was written in (the booking's), for `lang`. */
  locale: "en" | "ar";
  createdAt: string;
  editedAt: string | null;
  reply: { body: string; createdAt: string; editedAt: string | null } | null;
};

export type AgencyPageReview = PublicReview & {
  trip: { title: string; titleAr: string | null; slug: string; public: boolean };
};

function locale(value: string): "en" | "ar" {
  return value === "ar" ? "ar" : "en";
}

function reply(
  body: string | null,
  createdAt: string | null,
  editedAt: string | null,
): PublicReview["reply"] {
  return body && createdAt ? { body, createdAt, editedAt } : null;
}

function ratingMap<K extends string>(
  rows: ({ average: number; review_count: number } & Record<K, string>)[] | null,
  key: K,
): Map<string, Rating> {
  return new Map(
    (rows ?? []).map((row) => [
      row[key],
      { average: Number(row.average), count: row.review_count },
    ]),
  );
}

/** The rating functions read at most 100 ids a call (spec 0022 security review). */
const RATING_BATCH = 100;

function batches(ids: readonly string[]): string[][] {
  const unique = [...new Set(ids)];
  const out: string[][] = [];
  for (let i = 0; i < unique.length; i += RATING_BATCH) out.push(unique.slice(i, i + RATING_BATCH));
  return out;
}

/** AC-3, AC-8: each trip's published average and count; trips without a review are absent. */
export async function tripRatings(
  tripIds: readonly string[],
  supabase: Client = createPublicClient(),
): Promise<Map<string, Rating>> {
  const maps = await Promise.all(
    batches(tripIds).map(async (ids) => {
      const { data, error } = await supabase.schema("api").rpc("trip_ratings", { p_trip_ids: ids });
      if (error) throw new Error(`tripRatings failed (${error.code ?? "unknown"}).`);
      return ratingMap(data, "trip_id");
    }),
  );
  return new Map(maps.flatMap((map) => [...map]));
}

/** AC-3, AC-7: each agency's published average and count, over all its trips. */
export async function agencyRatings(
  agencyIds: readonly string[],
  supabase: Client = createPublicClient(),
): Promise<Map<string, Rating>> {
  const maps = await Promise.all(
    batches(agencyIds).map(async (ids) => {
      const { data, error } = await supabase
        .schema("api")
        .rpc("ratings_of_agencies", { p_agency_ids: ids });
      if (error) throw new Error(`agencyRatings failed (${error.code ?? "unknown"}).`);
      return ratingMap(data, "agency_id");
    }),
  );
  return new Map(maps.flatMap((map) => [...map]));
}

/** AC-6: a page of the trip's published reviews, newest first (one more row tells "Show more"). */
export async function tripReviews(
  tripId: string,
  page: { limit: number; offset: number },
): Promise<PublicReview[]> {
  const { data, error } = await createPublicClient().schema("api").rpc("trip_reviews", {
    p_trip_id: tripId,
    p_limit: page.limit,
    p_offset: page.offset,
  });
  if (error) throw new Error(`tripReviews failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    reviewerName: row.reviewer_name,
    tripMonth: row.trip_month,
    locale: locale(row.locale),
    createdAt: row.created_at,
    editedAt: row.edited_at,
    reply: reply(row.reply_body, row.reply_created_at, row.reply_edited_at),
  }));
}

/** AC-7: a page of the agency's published reviews across its trips, newest first. */
export async function agencyReviews(
  agencyId: string,
  page: { limit: number; offset: number },
): Promise<AgencyPageReview[]> {
  const { data, error } = await createPublicClient().schema("api").rpc("reviews_of_agency", {
    p_agency_id: agencyId,
    p_limit: page.limit,
    p_offset: page.offset,
  });
  if (error) throw new Error(`agencyReviews failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    reviewerName: row.reviewer_name,
    tripMonth: row.trip_month,
    locale: locale(row.locale),
    createdAt: row.created_at,
    editedAt: row.edited_at,
    reply: reply(row.reply_body, row.reply_created_at, row.reply_edited_at),
    trip: {
      title: row.trip_title,
      titleAr: row.trip_title_ar,
      slug: row.trip_slug,
      public: row.trip_public,
    },
  }));
}

/** Whether reviews are switched on (the public column of the one settings row). */
export async function reviewsEnabled(supabase: Client = createPublicClient()): Promise<boolean> {
  const { data, error } = await supabase
    .from("site_settings")
    .select("reviews_enabled")
    .maybeSingle();
  if (error) throw new Error(`reviewsEnabled failed (${error.code ?? "unknown"}).`);
  return data?.reviews_enabled === true;
}

export type BookingReview = {
  review: {
    id: string;
    rating: number;
    comment: string;
    reviewerName: string | null;
    status: "PUBLISHED" | "HIDDEN";
    hiddenReason: string | null;
    createdAt: string;
    editedAt: string | null;
  } | null;
  canWrite: boolean;
  canEdit: boolean;
  editableUntil: string | null;
};

/**
 * AC-4: the booking's review as its traveller sees it, and what they may do now. Call only after the
 * page opened the booking (link, checkout cookie, or account): this reads with the service role.
 */
export async function bookingReview(bookingId: string): Promise<BookingReview> {
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("review_for_booking", { p_booking_id: bookingId });
  if (error) throw new Error(`bookingReview failed (${error.code ?? "unknown"}).`);
  const row = data?.[0];
  if (!row) return { review: null, canWrite: false, canEdit: false, editableUntil: null };
  return {
    review: row.review_id
      ? {
          id: row.review_id,
          rating: row.rating,
          comment: row.comment,
          reviewerName: row.reviewer_name,
          status: row.status === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
          hiddenReason: row.hidden_reason,
          createdAt: row.created_at,
          editedAt: row.edited_at,
        }
      : null,
    canWrite: row.can_write,
    canEdit: row.can_edit,
    editableUntil: row.review_id ? row.editable_until : null,
  };
}

/** AC-4: references of the signed in tourist's completed bookings still waiting for a review. */
export async function myReviewableReferences(): Promise<Set<string>> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("my_reviewable_bookings");
  if (error) throw new Error(`myReviewableReferences failed (${error.code ?? "unknown"}).`);
  return new Set((data ?? []).map((row) => row.reference));
}

export type PortalReview = {
  id: string;
  rating: number;
  comment: string;
  reviewerName: string | null;
  tripMonth: string;
  locale: "en" | "ar";
  createdAt: string;
  editedAt: string | null;
  tripTitle: string;
  tripTitleAr: string | null;
  reply: {
    body: string;
    status: "PUBLISHED" | "HIDDEN";
    hiddenReason: string | null;
    createdAt: string;
    editedAt: string | null;
  } | null;
};

/** AC-10: the agency's published reviews (or only those without a reply), newest first. */
export async function portalReviews(
  supabase: Client,
  options: { unreplied: boolean; limit: number; offset: number },
): Promise<{ rows: PortalReview[]; total: number }> {
  const { data, error } = await supabase.schema("api").rpc("my_agency_reviews", {
    p_unreplied: options.unreplied,
    p_limit: options.limit,
    p_offset: options.offset,
  });
  if (error) throw new Error(`portalReviews failed (${error.code ?? "unknown"}).`);
  const rows = data ?? [];
  return {
    total: Number(rows[0]?.total_count ?? 0),
    rows: rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      reviewerName: row.reviewer_name,
      tripMonth: row.trip_month,
      locale: locale(row.locale),
      createdAt: row.created_at,
      editedAt: row.edited_at,
      tripTitle: row.trip_title,
      tripTitleAr: row.trip_title_ar,
      reply:
        row.reply_body && row.reply_created_at
          ? {
              body: row.reply_body,
              status: row.reply_status === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
              hiddenReason: row.reply_hidden_reason,
              createdAt: row.reply_created_at,
              editedAt: row.reply_edited_at,
            }
          : null,
    })),
  };
}

/** AC-10: the dashboard's "Reviews without your reply: N". */
export async function unrepliedReviewCount(supabase: Client): Promise<number> {
  const { data, error } = await supabase.schema("api").rpc("my_agency_unreplied_review_count");
  if (error) throw new Error(`unrepliedReviewCount failed (${error.code ?? "unknown"}).`);
  return data ?? 0;
}

export type AdminReviewFilter = "all" | "published" | "hidden" | "replied";
export const ADMIN_REVIEW_FILTERS: readonly AdminReviewFilter[] = [
  "all",
  "published",
  "hidden",
  "replied",
];

export type AdminReview = {
  id: string;
  bookingId: string;
  reference: string;
  tripTitle: string;
  agencyName: string;
  rating: number;
  comment: string;
  reviewerName: string | null;
  tripMonth: string;
  locale: "en" | "ar";
  via: "link" | "browser" | "account";
  status: "PUBLISHED" | "HIDDEN";
  hiddenReason: string | null;
  createdAt: string;
  editedAt: string | null;
  reply: {
    body: string;
    status: "PUBLISHED" | "HIDDEN";
    hiddenReason: string | null;
    createdAt: string;
    editedAt: string | null;
  } | null;
};

function via(value: string): AdminReview["via"] {
  return value === "account" ? "account" : value === "browser" ? "browser" : "link";
}

/** AC-11: every review (hidden ones too), newest first, by filter or for one booking. */
export async function adminReviews(
  supabase: Client,
  options: { filter: AdminReviewFilter; bookingId?: string; limit: number; offset: number },
): Promise<{ rows: AdminReview[]; total: number }> {
  const { data, error } = await supabase.schema("api").rpc("admin_reviews", {
    p_filter: options.filter,
    p_booking_id: options.bookingId,
    p_limit: options.limit,
    p_offset: options.offset,
  });
  if (error) throw new Error(`adminReviews failed (${error.code ?? "unknown"}).`);
  const rows = data ?? [];
  return {
    total: Number(rows[0]?.total_count ?? 0),
    rows: rows.map((row) => ({
      id: row.id,
      bookingId: row.booking_id,
      reference: row.reference,
      tripTitle: row.trip_title,
      agencyName: row.agency_name,
      rating: row.rating,
      comment: row.comment,
      reviewerName: row.reviewer_name,
      tripMonth: row.trip_month,
      locale: locale(row.locale),
      via: via(row.via),
      status: row.status === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
      hiddenReason: row.hidden_reason,
      createdAt: row.created_at,
      editedAt: row.edited_at,
      reply:
        row.reply_body && row.reply_created_at
          ? {
              body: row.reply_body,
              status: row.reply_status === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
              hiddenReason: row.reply_hidden_reason,
              createdAt: row.reply_created_at,
              editedAt: row.reply_edited_at,
            }
          : null,
    })),
  };
}
