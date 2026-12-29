import type { Metadata } from "next";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import {
  CompareCleanup,
  CompareViewed,
  RefreshOnVisible,
  SavedPicksLink,
} from "@/components/compare/compare-page-parts";
import { CompareTable } from "@/components/compare/compare-table";
import { estimateText, RatesNote } from "@/components/fx/price-estimate";
import { PublicFooter } from "@/components/public/public-footer";
import { BROWSE_BODY } from "@/components/public/layout";
import { PublicHeader } from "@/components/public/public-header";
import { PageHero } from "@/components/public/story-sections";
import { brandPhotos } from "@/config/brand-photos";
import { buttonClasses } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import type { SearchParams } from "@/lib/discovery/params";
import { pageMetadata } from "@/lib/discovery/seo";
import { parseCompareSlugs } from "@/lib/compare/params";
import { loadCompareDates, loadComparedTrips } from "@/lib/compare/queries";
import { buildCompareRows, type Translate } from "@/lib/compare/rows";
import { pricedAsCheapestDate } from "@/lib/departures/prices";
import { logger } from "@/lib/observability/logger";
import { type Rating, reviewsEnabled, tripRatings } from "@/lib/reviews/queries";
import { formatNumber } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> };

// Spec 0008 AC-4 to AC-8: the comparison, rendered on every request from `?trips=` (a shareable
// address); every fact comes from the database now. Never indexed; the canonical has no parameters.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "compare" });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: `${t("metaTitle")} · ${brand.name[locale]}`,
    description: t("metaDescription"),
    path: "/compare",
    search: "",
    indexable: false,
    ogImage: null,
  });
}

/** Spec 0022 AC-8: the ratings row's numbers, or null (no row) while reviews are off or unreadable. */
async function compareRatings(tripIds: string[]): Promise<ReadonlyMap<string, Rating> | null> {
  try {
    if (!(await reviewsEnabled())) return null;
    return await tripRatings(tripIds);
  } catch (error) {
    logger.warn("compare.ratings_read_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}

export default async function ComparePage({ params, searchParams }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const slugs = parseCompareSlugs((await searchParams).trips);
  const { trips, dropped } = await loadComparedTrips(slugs);
  const [dates, ratings] = await Promise.all([
    loadCompareDates(trips),
    compareRatings(trips.map((trip) => trip.id)),
  ]);
  // Spec 0024 AC-8: the estimate of the price the row shows (the lowest open date's).
  const estimates = await Promise.all(
    trips.map((trip, index) => {
      const result = dates[index];
      const piasters = pricedAsCheapestDate(trip, result && !result.failed ? result.rows : []).trip
        .price_per_person_piasters;
      return piasters === null ? null : estimateText(piasters, locale);
    }),
  );
  const tAll = await getTranslations({ locale });
  const t = await getTranslations({ locale, namespace: "compare" });
  const rows = buildCompareRows(
    trips,
    dates,
    locale,
    tAll as unknown as Translate,
    estimates,
    ratings,
  );
  const linkClass =
    "inline-flex min-h-11 items-center rounded-control font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

  return (
    <>
      <PublicHeader locale={locale} overlay />
      <main className="relative flex-1">
        {/* Spec 0013 round 4, AC-23: the browse page hero, then the table. */}
        <PageHero
          id="compare-title"
          imageSrc={brandPhotos.compareHero}
          intro={t("intro")}
          parts={{ before: t("title") }}
        />
        <div className={`${BROWSE_BODY} min-w-0`}>
          {dropped.length > 0 && (
            <Notice tone="info">
              {t("dropped", {
                count: dropped.length,
                countText: formatNumber(dropped.length, locale),
              })}
            </Notice>
          )}

          <div>
            {trips.length === 0 ? (
              <section className="flex flex-col items-start gap-3 rounded-card bg-muted p-6 lg:p-8">
                <h2 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
                  {t("empty.title")}
                </h2>
                <p className="max-w-prose text-body text-ink-muted">{t("empty.body")}</p>
                <div className="flex flex-wrap gap-3">
                  <Link href="/trips" className={buttonClasses("primary")}>
                    {t("empty.browse")}
                  </Link>
                  <SavedPicksLink className={linkClass} />
                </div>
              </section>
            ) : (
              <>
                <CompareTable rows={rows} slugs={trips.map((trip) => trip.slug)} locale={locale} />
                {estimates.some(Boolean) && (
                  <div className="mt-4">
                    <RatesNote locale={locale} />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>
      <PublicFooter locale={locale} />
      <CompareCleanup dropped={dropped} />
      <CompareViewed tripIds={trips.map((trip) => trip.id)} locale={locale} />
      <RefreshOnVisible />
    </>
  );
}
