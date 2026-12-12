"use server";

import { z } from "zod";
import {
  AGENCY_REVIEWS_PAGE,
  type AgencyPageReview,
  agencyReviews,
  type PublicReview,
  TRIP_REVIEWS_PAGE,
  tripReviews,
} from "./queries";

// Spec 0022 AC-6, AC-7: "Show more reviews". A public read of the next page of published reviews
// (nothing while reviews are off), the same rows the page rendered; one extra row says whether
// there are more.

const MAX_OFFSET = 1000;

const moreSchema = z.object({
  kind: z.enum(["trip", "agency"]),
  id: z.uuid(),
  offset: z.int().min(0).max(MAX_OFFSET),
});

export type MoreReviews =
  | { kind: "trip"; reviews: PublicReview[]; more: boolean }
  | { kind: "agency"; reviews: AgencyPageReview[]; more: boolean };

export async function loadMoreReviews(input: {
  kind: "trip" | "agency";
  id: string;
  offset: number;
}): Promise<MoreReviews | null> {
  const parsed = moreSchema.safeParse(input);
  if (!parsed.success) return null;
  const { kind, id, offset } = parsed.data;
  if (kind === "trip") {
    const rows = await tripReviews(id, { limit: TRIP_REVIEWS_PAGE + 1, offset });
    return {
      kind,
      reviews: rows.slice(0, TRIP_REVIEWS_PAGE),
      more: rows.length > TRIP_REVIEWS_PAGE,
    };
  }
  const rows = await agencyReviews(id, { limit: AGENCY_REVIEWS_PAGE + 1, offset });
  return {
    kind,
    reviews: rows.slice(0, AGENCY_REVIEWS_PAGE),
    more: rows.length > AGENCY_REVIEWS_PAGE,
  };
}
