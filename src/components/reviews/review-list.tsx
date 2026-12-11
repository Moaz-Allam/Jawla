"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { AppLocale } from "@/i18n/routing";
import { loadMoreReviews } from "@/lib/reviews/public-actions";
import type { AgencyPageReview, PublicReview } from "@/lib/reviews/queries";
import { ReviewItem } from "./review-item";

// Spec 0022 AC-6, AC-7: the published reviews, newest first, with "Show more reviews" loading the
// next page in place. The trip page passes its reviews; the agency page passes reviews with their
// trip (a link while the trip is visible).

type Props = { locale: AppLocale; agencyName: { text: string; lang: string }; more: boolean } & (
  | { kind: "trip"; tripId: string; reviews: PublicReview[] }
  | { kind: "agency"; agencyId: string; reviews: AgencyPageReview[] }
);

function tripOf(review: AgencyPageReview, locale: AppLocale) {
  const arabic = locale === "ar" && review.trip.titleAr;
  return {
    title: arabic ? (review.trip.titleAr ?? review.trip.title) : review.trip.title,
    lang: arabic ? "ar" : "en",
    href: review.trip.public ? `/trips/${review.trip.slug}` : null,
  };
}

export function ReviewList(props: Props) {
  const t = useTranslations("reviews");
  const [reviews, setReviews] = useState<(PublicReview | AgencyPageReview)[]>(props.reviews);
  const [more, setMore] = useState(props.more);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function showMore() {
    setFailed(false);
    startTransition(async () => {
      const next = await loadMoreReviews({
        kind: props.kind,
        id: props.kind === "trip" ? props.tripId : props.agencyId,
        offset: reviews.length,
      }).catch(() => null);
      if (!next) {
        setFailed(true);
        return;
      }
      const seen = new Set(reviews.map((review) => review.id));
      setReviews([...reviews, ...next.reviews.filter((review) => !seen.has(review.id))]);
      setMore(next.more);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-6">
        {reviews.map((review) => (
          <li key={review.id}>
            <ReviewItem
              review={review}
              locale={props.locale}
              agencyName={props.agencyName}
              trip={
                props.kind === "agency"
                  ? tripOf(review as AgencyPageReview, props.locale)
                  : undefined
              }
            />
          </li>
        ))}
      </ul>
      {failed && <Notice tone="error">{t("moreFailed")}</Notice>}
      {more && (
        <div>
          <Button
            type="button"
            variant="secondary"
            onClick={showMore}
            pending={pending}
            pendingLabel={t("loading")}
          >
            {t("showMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
