import { getTranslations } from "next-intl/server";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { type PublicReview, type Rating } from "@/lib/reviews/queries";
import { ReviewList } from "./review-list";
import { RatingSummary } from "./stars";

// Spec 0022 AC-6, AC-7: the body of a Reviews section. The average and count, then the published
// reviews newest first with "Show more reviews"; with none, the trip page says who can review and
// the agency page shows nothing. The page loaded the first page and the rating (the same numbers
// its structured data carries).

export async function TripReviews({
  tripId,
  locale,
  agencyName,
  rating,
  reviews,
  more,
}: {
  tripId: string;
  locale: AppLocale;
  agencyName: { text: string; lang: string };
  rating: Rating | null;
  reviews: PublicReview[];
  more: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "reviews" });
  if (!rating || reviews.length === 0) {
    return <p className="text-body text-ink-muted">{t("none", { brand: brand.name[locale] })}</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      <RatingSummary rating={rating} locale={locale} />
      <ReviewList
        kind="trip"
        tripId={tripId}
        locale={locale}
        agencyName={agencyName}
        reviews={reviews}
        more={more}
      />
    </div>
  );
}
