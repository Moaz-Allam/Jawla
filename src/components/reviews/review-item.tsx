import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import type { PublicReview } from "@/lib/reviews/queries";
import { formatNumber, localeTag } from "@/lib/trips/format";
import { Stars } from "./stars";

// Spec 0022 AC-6, AC-7: one published review. The stars with their text equivalent, the name (or
// "Verified traveller"), "Verified booking · Travelled March 2027", the comment in the language it
// was written in, "Edited" when edited, and the agency's reply under it. Every text renders escaped
// (React; rule 11) and keeps its line breaks. On the agency page it also names the trip, a link while
// the trip is visible. Universal: rendered on the server and by the "Show more" list.

export function formatTripMonth(month: string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}T00:00:00Z`));
}

export function formatReviewDate(instant: string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Cairo",
  }).format(new Date(instant));
}

export function ReviewItem({
  review,
  locale,
  agencyName,
  trip,
}: {
  review: PublicReview;
  locale: AppLocale;
  /** The agency's display name, for "Reply from …". */
  agencyName: { text: string; lang: string };
  /** The agency page names the trip; `href` only while the trip is visible. */
  trip?: { title: string; lang: string; href: string | null };
}) {
  const t = useTranslations("reviews");
  return (
    <article className="flex flex-col gap-3 border-b border-ink/10 pb-6 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars
          value={review.rating}
          label={t("outOf", { rating: formatNumber(review.rating, locale) })}
        />
        <p className="text-body font-semibold text-ink" dir="auto">
          {review.reviewerName ?? t("verifiedTraveller")}
        </p>
      </div>
      <p className="text-small text-ink-muted">
        {t("verified", { month: formatTripMonth(review.tripMonth, locale) })}
        {" · "}
        <time dateTime={review.createdAt}>{formatReviewDate(review.createdAt, locale)}</time>
        {review.editedAt && <> · {t("edited")}</>}
      </p>
      {trip && (
        <p className="text-small text-ink">
          {t("tripLabel")}{" "}
          {trip.href ? (
            <Link
              href={trip.href}
              lang={trip.lang}
              dir="auto"
              className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {trip.title}
            </Link>
          ) : (
            <span lang={trip.lang} dir="auto" className="font-semibold">
              {trip.title}
            </span>
          )}
        </p>
      )}
      <p className="text-body whitespace-pre-line text-ink" lang={review.locale} dir="auto">
        {review.comment}
      </p>
      {review.reply && (
        <div className="ms-4 flex flex-col gap-1 rounded-control bg-muted px-4 py-3">
          <p className="text-small font-semibold text-ink">
            {t.rich("replyFrom", {
              agency: () => (
                <span lang={agencyName.lang} dir="auto">
                  {agencyName.text}
                </span>
              ),
            })}
            <span className="font-normal text-ink-muted">
              {" · "}
              <time dateTime={review.reply.editedAt ?? review.reply.createdAt}>
                {formatReviewDate(review.reply.editedAt ?? review.reply.createdAt, locale)}
              </time>
              {review.reply.editedAt && (
                <>
                  {" · "}
                  {t("edited")}
                </>
              )}
            </span>
          </p>
          <p className="text-body whitespace-pre-line text-ink" dir="auto">
            {review.reply.body}
          </p>
        </div>
      )}
    </article>
  );
}
