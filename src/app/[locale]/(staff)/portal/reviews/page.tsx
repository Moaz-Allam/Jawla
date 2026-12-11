import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PortalPagination } from "@/components/portal/portal-pagination";
import { ReplyForm } from "@/components/reviews/reply-form";
import { formatReviewDate, formatTripMonth } from "@/components/reviews/review-item";
import { Stars } from "@/components/reviews/stars";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { parsePage } from "@/lib/admin/paging";
import { requireStaffPage } from "@/lib/auth/session";
import type { SearchParams } from "@/lib/discovery/params";
import { PORTAL_REVIEWS_PAGE, portalReviews, reviewsEnabled } from "@/lib/reviews/queries";
import { createClient } from "@/lib/supabase/server";
import { formatNumber } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: AppLocale }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("reviews.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

const tab =
  "inline-flex min-h-11 items-center rounded-pill px-4 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

// Spec 0022 AC-10: the agency's published reviews, newest first (or only those without a reply),
// each with its reply. The same public fields everyone sees (rule 3): no booking, no contact. The
// agency cannot hide or edit a review, and a hidden review is not listed.
export default async function PortalReviews({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaffPage("portal", locale);
  const t = await getTranslations({ locale, namespace: "portal.reviews" });
  const tReviews = await getTranslations({ locale, namespace: "reviews" });
  const raw = await searchParams;
  const unreplied = raw.filter === "unreplied";

  if (!(await reviewsEnabled())) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="text-body text-ink-muted">{t("off")}</p>
      </div>
    );
  }

  const page = parsePage(raw.page);
  const { rows, total } = await portalReviews(await createClient(), {
    unreplied,
    limit: PORTAL_REVIEWS_PAGE,
    offset: (page - 1) * PORTAL_REVIEWS_PAGE,
  });
  const lastPage = Math.max(1, Math.ceil(total / PORTAL_REVIEWS_PAGE));
  const query = (p: number) =>
    `/portal/reviews?${new URLSearchParams({
      ...(unreplied ? { filter: "unreplied" } : {}),
      ...(p > 1 ? { page: String(p) } : {}),
    })}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="text-body text-ink-muted">{t("intro", { brand: brand.name[locale] })}</p>
      </div>
      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {[
            { key: "all", href: "/portal/reviews", current: !unreplied },
            { key: "unreplied", href: "/portal/reviews?filter=unreplied", current: unreplied },
          ].map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={item.current ? "page" : undefined}
                className={`${tab} ${item.current ? "bg-primary text-surface" : "bg-muted text-ink hover:text-primary"}`}
              >
                {t(`filters.${item.key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {rows.length === 0 ? (
        <p className="text-body text-ink-muted">{unreplied ? t("noneUnreplied") : t("none")}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {rows.map((review) => {
            const arabicTitle = locale === "ar" && review.tripTitleAr;
            return (
              <li key={review.id}>
                <article className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Stars
                      value={review.rating}
                      label={tReviews("outOf", { rating: formatNumber(review.rating, locale) })}
                    />
                    <p className="text-body font-semibold text-ink" dir="auto">
                      {review.reviewerName ?? tReviews("verifiedTraveller")}
                    </p>
                  </div>
                  <p className="text-small text-ink-muted">
                    <span lang={arabicTitle ? "ar" : "en"} dir="auto" className="font-semibold">
                      {arabicTitle ? review.tripTitleAr : review.tripTitle}
                    </span>
                    {" · "}
                    {tReviews("verified", { month: formatTripMonth(review.tripMonth, locale) })}
                    {" · "}
                    <time dateTime={review.createdAt}>
                      {formatReviewDate(review.createdAt, locale)}
                    </time>
                    {review.editedAt && <> · {tReviews("edited")}</>}
                  </p>
                  <p
                    className="text-body whitespace-pre-line text-ink"
                    lang={review.locale}
                    dir="auto"
                  >
                    {review.comment}
                  </p>
                  <ReplyForm
                    reviewId={review.id}
                    reply={
                      review.reply
                        ? {
                            body: review.reply.body,
                            hidden: review.reply.status === "HIDDEN",
                            hiddenReason: review.reply.hiddenReason,
                          }
                        : null
                    }
                  />
                </article>
              </li>
            );
          })}
        </ul>
      )}
      {total > 0 && (
        <p className="text-small text-ink-muted">
          {t("count", { count: total, number: formatNumber(total, locale) })}
        </p>
      )}
      <PortalPagination current={page} lastPage={lastPage} hrefFor={query} locale={locale} />
    </div>
  );
}
