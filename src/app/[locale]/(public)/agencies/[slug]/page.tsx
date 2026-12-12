import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgencyCollage } from "@/components/agencies/agency-collage";
import { AgencyLogo } from "@/components/agencies/agency-logo";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { AgencyViewed } from "@/components/agencies/agency-viewed";
import { ListingView } from "@/components/discovery/listing-view";
import type { GalleryItemView } from "@/components/media/media-gallery";
import { PublicFooter } from "@/components/public/public-footer";
import { DetailHero } from "@/components/public/detail-hero";
import { PublicHeader } from "@/components/public/public-header";
import { ReviewList } from "@/components/reviews/review-list";
import { RatingSummary } from "@/components/reviews/stars";
import { JsonLd } from "@/components/seo/json-ld";
import { ChevronEndIcon } from "@/components/ui/icons";
import { standIn } from "@/config/stand-in-media";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { agencyOgImage, descriptionFromAbout, profileIndexable } from "@/lib/agencies/profile";
import { loadAgencyBySlug, loadAgencyMedia } from "@/lib/agencies/queries";
import { agencyDisplayName } from "@/lib/discovery/home";
import { filterTrips, pageOf, priceRange, sortTrips } from "@/lib/discovery/listing";
import { listingQuery, scopedListingParams, type SearchParams } from "@/lib/discovery/params";
import { loadCardDepartures, loadVisibleTrips } from "@/lib/discovery/queries";
import { pageMetadata, publicPath } from "@/lib/discovery/seo";
import { displayContext } from "@/lib/fx/display";
import { priceFilter } from "@/lib/fx/filter";
import { logger } from "@/lib/observability/logger";
import { formatRating } from "@/lib/reviews/format";
import {
  AGENCY_REVIEWS_PAGE,
  type AgencyPageReview,
  agencyRatings,
  agencyReviews,
  type Rating,
  reviewsEnabled,
} from "@/lib/reviews/queries";
import { agencyJsonLd, breadcrumbJsonLd } from "@/lib/seo/json-ld";
import { localePath, siteUrl } from "@/lib/site";
import { paragraphs } from "@/lib/trips/content";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<SearchParams>;
};

// An agency's public page (spec 0006 AC-4, AC-5, AC-9, AC-11 to AC-13): header, facts, About, the
// gallery, then its visible trips through the destination page's listing view with the agency fixed.
// An unknown or disabled agency is the localized 404 (row level security returns no row). It never
// shows contacts, staff, a website, or a direct booking link (rule 3, brief §7).

// Agency content is English (Q20); it reads correctly inside Arabic pages with these attributes.
const CONTENT = { lang: "en", dir: "auto" } as const;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  await connection();
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const agency = await loadAgencyBySlug(slug);
  if (!agency) return {};
  const state = scopedListingParams(await searchParams);
  const [trips, media] = await Promise.all([loadVisibleTrips(), loadAgencyMedia(agency.id)]);
  const hasTrips = trips.some((trip) => trip.agency.id === agency.id);
  const t = await getTranslations({ locale, namespace: "discovery.agency" });
  const name = agencyDisplayName(agency, locale);
  const og = agencyOgImage(media, agency.logoPath);
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { name, brand: brand.name[locale] }),
    description:
      descriptionFromAbout(agency.about) ??
      t("metaDescription", { name, brand: brand.name[locale] }),
    path: `/agencies/${agency.slug}`,
    search: listingQuery(state),
    indexable: profileIndexable(state, hasTrips),
    ogImage: og ? { url: mediaUrl(og.path), width: og.width, height: og.height } : null,
  });
}

/**
 * Spec 0022 AC-7: the agency's rating and its newest reviews, or null while reviews are off. A failed
 * read leaves them out rather than failing the page.
 */
async function loadAgencyReviews(
  agencyId: string,
): Promise<{ rating: Rating | null; first: AgencyPageReview[]; more: boolean } | null> {
  try {
    if (!(await reviewsEnabled())) return null;
    const [ratings, rows] = await Promise.all([
      agencyRatings([agencyId]),
      agencyReviews(agencyId, { limit: AGENCY_REVIEWS_PAGE + 1, offset: 0 }),
    ]);
    return {
      rating: ratings.get(agencyId) ?? null,
      first: rows.slice(0, AGENCY_REVIEWS_PAGE),
      more: rows.length > AGENCY_REVIEWS_PAGE,
    };
  } catch (error) {
    logger.warn("agency.reviews_read_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}

export default async function AgencyPage({ params, searchParams }: Props) {
  await connection();
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const agency = await loadAgencyBySlug(slug);
  if (!agency) notFound();
  const t = await getTranslations({ locale, namespace: "discovery.agency" });
  const tDesign = await getTranslations({ locale, namespace: "discovery.agencyDesign" });

  // Spec 0005 AC-24: `min` and `max` in the URL's `cur` (EGP without it); dropped without a fresh rate.
  const display = await displayContext();
  const price = priceFilter(scopedListingParams(await searchParams), display.fresh, display.chosen);
  const state = price.state;
  const [trips, media] = await Promise.all([loadVisibleTrips(), loadAgencyMedia(agency.id)]);
  const inScope = trips.filter((trip) => trip.agency.id === agency.id);
  const matches = sortTrips(filterTrips(inScope, state, price.bounds), state.sort);
  const page = pageOf(matches, state.page, platform.listingPageSize);
  const basePath = `/agencies/${agency.slug}`;
  if (page.outOfRange) {
    redirect(`${localePath(locale, basePath)}${listingQuery({ ...state, page: page.lastPage })}`);
  }
  const [next, reviews] = await Promise.all([
    loadCardDepartures(page.items.map((trip) => trip.id)),
    loadAgencyReviews(agency.id),
  ]);
  const tReviews = await getTranslations({ locale, namespace: "reviews" });

  const name = agencyDisplayName(agency, locale);
  const nameLang = locale === "ar" && agency.nameAr ? "ar" : "en";
  const about = paragraphs(agency.about);
  const gallery: GalleryItemView[] = media.map((item) => ({
    id: item.id,
    kind: item.kind,
    src: mediaUrl(item.storagePath),
    posterSrc: item.posterPath ? mediaUrl(item.posterPath) : null,
    width: item.width,
    height: item.height,
    // AC-9: the caption, else the agency's name.
    alt: item.caption ?? name,
  }));
  // Spec 0018 AC-6: the breadcrumb and the agency's public facts as structured data, from this read
  // (public columns only, rule 3); the description is the meta description's text.
  const base = siteUrl();
  const structuredData = [
    breadcrumbJsonLd(base, [
      { name: t("home"), path: publicPath(locale, "/") },
      { name: t("agencies"), path: publicPath(locale, "/agencies") },
      { name, path: publicPath(locale, basePath) },
    ]),
    agencyJsonLd({
      base,
      locale,
      toUrl: mediaUrl,
      agency,
      description:
        descriptionFromAbout(agency.about) ??
        t("metaDescription", { name, brand: brand.name[locale] }),
    }),
  ];
  const crumbLink =
    "inline-flex min-h-11 items-center rounded-control underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface";

  return (
    <>
      <JsonLd nodes={structuredData} />
      {/* Spec 0013 round 4, AC-24: detail pages get the solid header (as the trip page). */}
      <PublicHeader locale={locale} />
      <main className="relative flex-1">
        {/* Spec 0013: the reference's location detail hero, for the agency. Owner 2026-12-05: its
            photo side is a collage of every photo and video the agency shows (spec 0006 AC-9). */}
        <DetailHero
          id="agency-title"
          visual={
            gallery.length > 0 ? (
              <AgencyCollage items={gallery} title={name} label={t("galleryLabel", { name })} />
            ) : undefined
          }
          breadcrumb={
            // Spec 0018 AC-6: Home, Agencies, the agency, with 44px tap targets (spec 0005 AC-18).
            <nav aria-label={t("breadcrumb")}>
              <ol className="flex flex-wrap items-center gap-x-1.5 text-small text-ink-faint">
                <li>
                  <Link href="/" className={crumbLink}>
                    {t("home")}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li>
                  <Link href="/agencies" className={crumbLink}>
                    {t("agencies")}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li aria-current="page" className="text-surface" lang={nameLang} dir="auto">
                  {name}
                </li>
              </ol>
            </nav>
          }
          kicker={tDesign("kicker")}
          imageSrc={gallery.find((item) => item.kind === "photo")?.src ?? standIn.spotlight}
          title={
            <span lang={nameLang} dir="auto">
              {name}
            </span>
          }
          mark={<AgencyLogo name={name} logoPath={agency.logoPath} size="lg" />}
          badge={
            agency.verifiedAt ? (
              <div className="text-surface">
                <VerifiedBadge locale={locale} withInfo size="body" />
              </div>
            ) : null
          }
          rows={[
            ...(agency.officeArea ? [[tDesign("rows.area"), agency.officeArea] as const] : []),
            ...(agency.foundedYear !== null
              ? [[tDesign("rows.since"), String(agency.foundedYear)] as const]
              : []),
            [tDesign("rows.trips"), formatNumber(inScope.length, locale)],
            // Spec 0022 AC-7: the published average and count over all its trips.
            ...(reviews?.rating
              ? [
                  [
                    tDesign("rows.rating"),
                    tReviews("summary", {
                      average: formatRating(reviews.rating.average, locale),
                      count: reviews.rating.count,
                      number: formatNumber(reviews.rating.count, locale),
                    }),
                  ] as const,
                ]
              : []),
          ]}
          action={{ href: "#agency-trips", label: tDesign("explore") }}
        />
        <div id="agency-trips" className="scroll-mt-5" />

        {about.length > 0 && (
          // Owner 2026-12-05: the same column and heading size as the trips list below it.
          <div className="mx-auto w-full max-w-[91.25rem] px-5 pt-10 md:px-7.5 xl:pt-16">
            <section aria-labelledby="agency-about" className="flex flex-col gap-3">
              <h2
                id="agency-about"
                className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md"
              >
                {t("aboutTitle")}
              </h2>
              <div
                className="flex max-w-prose flex-col gap-4 text-body text-ink-muted"
                {...CONTENT}
              >
                {about.map((paragraph, index) => (
                  <p key={index} className="whitespace-pre-line">
                    {paragraph}
                  </p>
                ))}
              </div>
            </section>
          </div>
        )}

        <ListingView
          locale={locale}
          state={state}
          basePath={basePath}
          formAction={localePath(locale, basePath)}
          heading={
            // Owner 2026-12-05: no count under the title; the list's own count line says it once.
            <h2 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
              {t.rich("tripsTitle", {
                name,
                agency: (chunks) => (
                  <bdi lang={nameLang} dir="auto">
                    {chunks}
                  </bdi>
                ),
              })}
            </h2>
          }
          page={page}
          nextByTrip={next}
          destinations={[]}
          currentDestination={null}
          priceRange={priceRange(inScope)}
          priceForm={price.form}
          filterDropped={price.dropped}
          emptyScope={inScope.length === 0}
          emptyScopeMessage={{
            title: t("noTrips"),
            hint: t("noTripsHint"),
            action: { href: "/trips", label: t("allTrips") },
          }}
          cardHeadingLevel="h3"
        />

        {reviews?.rating && reviews.first.length > 0 && (
          // Spec 0022 AC-7: its 6 newest published reviews, each naming its trip (a link while the
          // trip is visible), and "Show more reviews".
          <div className="mx-auto w-full max-w-[91.25rem] px-5 pb-16 md:px-7.5">
            <section aria-labelledby="agency-reviews" className="flex flex-col gap-5">
              <h2
                id="agency-reviews"
                className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md"
              >
                {tReviews("title")}
              </h2>
              <RatingSummary rating={reviews.rating} locale={locale} />
              <div className="max-w-prose">
                <ReviewList
                  kind="agency"
                  agencyId={agency.id}
                  locale={locale}
                  agencyName={{ text: name, lang: nameLang }}
                  reviews={reviews.first}
                  more={reviews.more}
                />
              </div>
            </section>
          </div>
        )}
      </main>
      <PublicFooter locale={locale} />
      {/* Spec 0008 AC-3: the comparison bar, after the footer so its spacer keeps the end reachable. */}
      <CompareBar />
      <AgencyViewed slug={agency.slug} locale={locale} />
    </>
  );
}
