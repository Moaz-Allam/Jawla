import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { Link } from "@/i18n/navigation";
import { PAGE_SIZE, parsePage } from "@/lib/admin/paging";
import { requireStaffPage } from "@/lib/auth/session";
import type { SearchParams } from "@/lib/discovery/params";
import {
  ADMIN_REVIEW_FILTERS,
  type AdminReviewFilter,
  adminReviews,
  reviewsEnabled,
} from "@/lib/reviews/queries";
import { createClient } from "@/lib/supabase/server";
import { AdminReviewCard } from "./admin-review-card";
import { ReviewsSwitch } from "./moderation-form";

type Props = { searchParams: Promise<SearchParams> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin.reviews" });
  return { title: t("metaTitle") };
}

const tab =
  "inline-flex min-h-11 items-center rounded-pill px-4 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

// Spec 0022 AC-11: every review, latest activity first (a new review, an edit, or a reply), hidden
// ones included, by filter; the reviews switch on top (there is no separate Settings page: the
// switch lives with what it controls).
export default async function AdminReviewsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const t = await getTranslations({ locale: "en", namespace: "admin.reviews" });
  const raw = await searchParams;
  const filter: AdminReviewFilter = ADMIN_REVIEW_FILTERS.includes(raw.filter as AdminReviewFilter)
    ? (raw.filter as AdminReviewFilter)
    : "all";
  const page = parsePage(raw.page);
  const supabase = await createClient();
  const [enabled, { rows, total }] = await Promise.all([
    reviewsEnabled(supabase),
    adminReviews(supabase, {
      filter,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
  ]);
  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-1 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </div>

      <section aria-labelledby="reviews-switch" className={card}>
        <h2 id="reviews-switch" className="mb-2 text-h2 font-bold text-ink md:text-h2-lg">
          {t("switch.title")}
        </h2>
        <p className="mb-4 max-w-2xl text-small text-ink-muted">{t("switch.body")}</p>
        <ReviewsSwitch enabled={enabled} />
      </section>

      <section aria-labelledby="reviews-list" className={`${card} flex flex-col gap-4`}>
        <h2 id="reviews-list" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("listTitle")}
        </h2>
        <nav aria-label={t("filterLabel")}>
          <ul className="flex flex-wrap gap-2">
            {ADMIN_REVIEW_FILTERS.map((key) => (
              <li key={key}>
                <Link
                  href={key === "all" ? "/admin/reviews" : `/admin/reviews?filter=${key}`}
                  aria-current={filter === key ? "page" : undefined}
                  className={`${tab} ${filter === key ? "bg-primary text-surface" : "bg-muted text-ink hover:text-primary"}`}
                >
                  {t(`filters.${key}`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {rows.length === 0 ? (
          <p className="text-body text-ink-muted">{t("none")}</p>
        ) : (
          <ol className="flex flex-col gap-4">
            {rows.map((review) => (
              <li key={review.id}>
                <AdminReviewCard review={review} />
              </li>
            ))}
          </ol>
        )}
        <Pagination
          page={page}
          total={total}
          path="/admin/reviews"
          query={filter !== "all" ? { filter } : {}}
        />
      </section>
    </div>
  );
}
