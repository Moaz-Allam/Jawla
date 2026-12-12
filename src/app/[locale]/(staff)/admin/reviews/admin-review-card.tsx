import { getTranslations } from "next-intl/server";
import { Stars } from "@/components/reviews/stars";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import type { AdminReview } from "@/lib/reviews/queries";
import { ModerationForm } from "./moderation-form";

/**
 * Spec 0022 AC-11: one review as admins see it: the stars, comment, name, trip, agency, booking
 * (a link, unless on its own booking page), how it was written (with a caution for the email link,
 * which anyone it was forwarded to can use), the reply, and Hide or Restore for each. Text renders
 * escaped (rule 11).
 */
export async function AdminReviewCard({
  review,
  showBooking = true,
}: {
  review: AdminReview;
  showBooking?: boolean;
}) {
  const t = await getTranslations({ locale: "en", namespace: "admin.reviews" });
  const tReviews = await getTranslations({ locale: "en", namespace: "reviews" });

  return (
    <article className="flex flex-col gap-3 rounded-control bg-bg px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Stars value={review.rating} label={tReviews("outOf", { rating: String(review.rating) })} />
        <StatusBadge tone={review.status === "HIDDEN" ? "danger" : "success"}>
          {t(`statuses.${review.status}`)}
        </StatusBadge>
        <span className="text-small text-ink-muted">
          {formatCairo(review.createdAt)}
          {review.editedAt && <> · {t("editedAt", { date: formatCairo(review.editedAt) })}</>}
        </span>
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-small sm:grid-cols-2">
        <div className="flex gap-2">
          <dt className="text-ink-muted">{t("name")}</dt>
          <dd className="text-ink" dir="auto">
            {review.reviewerName ?? tReviews("verifiedTraveller")}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">{t("trip")}</dt>
          <dd className="text-ink" lang="en" dir="auto">
            {review.tripTitle}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">{t("agency")}</dt>
          <dd className="text-ink" lang="en" dir="auto">
            {review.agencyName}
          </dd>
        </div>
        {showBooking && (
          <div className="flex gap-2">
            <dt className="text-ink-muted">{t("booking")}</dt>
            <dd>
              <Link
                href={`/admin/bookings/${review.reference}`}
                className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                dir="ltr"
              >
                {review.reference}
              </Link>
            </dd>
          </div>
        )}
        <div className="flex gap-2">
          <dt className="text-ink-muted">{t("written")}</dt>
          <dd className="text-ink">{t(`via.${review.via}`)}</dd>
        </div>
      </dl>
      {review.via === "link" && (
        <p className="rounded-control bg-surface px-3 py-2 text-small font-semibold text-ink">
          {t("linkCaution")}
        </p>
      )}
      <p className="text-body whitespace-pre-line text-ink" lang={review.locale} dir="auto">
        {review.comment}
      </p>
      {review.status === "HIDDEN" && review.hiddenReason && (
        <div>
          <p className="text-small font-semibold text-ink">{t("hiddenReason")}</p>
          <p className="text-body whitespace-pre-line text-ink" dir="auto">
            {review.hiddenReason}
          </p>
        </div>
      )}
      {/* Keyed by the state: once the page refreshes, Hide turns into Restore (and back). */}
      <ModerationForm
        key={review.status}
        reviewId={review.id}
        target="review"
        hidden={review.status === "HIDDEN"}
      />
      {review.reply && (
        <div className="ms-4 flex flex-col gap-2 rounded-control bg-surface px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-small font-semibold text-ink">{t("reply")}</p>
            <StatusBadge tone={review.reply.status === "HIDDEN" ? "danger" : "success"}>
              {t(`statuses.${review.reply.status}`)}
            </StatusBadge>
          </div>
          <p className="text-body whitespace-pre-line text-ink" dir="auto">
            {review.reply.body}
          </p>
          {review.reply.status === "HIDDEN" && review.reply.hiddenReason && (
            <p className="text-small text-ink-muted" dir="auto">
              {t("hiddenReason")}: {review.reply.hiddenReason}
            </p>
          )}
          <ModerationForm
            key={review.reply.status}
            reviewId={review.id}
            target="reply"
            hidden={review.reply.status === "HIDDEN"}
          />
        </div>
      )}
    </article>
  );
}
