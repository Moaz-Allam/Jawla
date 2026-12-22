import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { ListingViewed } from "@/components/discovery/discovery-events";
import { ListingView } from "@/components/discovery/listing-view";
import { PublicFooter } from "@/components/public/public-footer";
import { PageHero } from "@/components/public/story-sections";
import { PublicHeader } from "@/components/public/public-header";
import { JsonLd } from "@/components/seo/json-ld";
import { ChevronEndIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { displayContext } from "@/lib/fx/display";
import { priceFilter } from "@/lib/fx/filter";
import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";
import { destinationsWithTrips } from "@/lib/discovery/home";
import { filterTrips, pageOf, priceRange, sortTrips } from "@/lib/discovery/listing";
import { listingQuery, scopedListingParams, type SearchParams } from "@/lib/discovery/params";
import { loadCardDepartures, loadDestinations, loadVisibleTrips } from "@/lib/discovery/queries";
import { destinationName } from "@/lib/discovery/localized";
import { listingIndexable, pageMetadata, publicPath } from "@/lib/discovery/seo";
import { breadcrumbJsonLd } from "@/lib/seo/json-ld";
import { localePath, siteUrl } from "@/lib/site";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import { standIn } from "@/config/stand-in-media";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<SearchParams>;
};

// A destination page (spec 0005 AC-8): its banner, name, and trip count, then the same listing as
// /trips with the destination fixed. Unknown slugs are the localized 404; a destination with no
// visible trip says so and is not indexed.

const loadDestination = cache(async (slug: string) => {
  if (slug.length > SLUG_MAX || !SLUG_PATTERN.test(slug)) return null;
  const destinations = await loadDestinations();
  return destinations.find((destination) => destination.slug === slug) ?? null;
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  await connection();
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const destination = await loadDestination(slug);
  if (!destination) return {};
  const state = scopedListingParams(await searchParams);
  const trips = await loadVisibleTrips();
  const empty = !trips.some((trip) => trip.destination.slug === slug);
  const t = await getTranslations({ locale, namespace: "discovery.destination" });
  // Spec 0018 AC-13: the Arabic templates take the Arabic name where set.
  const name = destinationName(destination, locale).text;
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { name, brand: brand.name[locale] }),
    description: t("metaDescription", { name }),
    path: `/destinations/${slug}`,
    search: listingQuery(state),
    indexable: listingIndexable(state, empty),
    ogImage: destination.imagePath ? { url: mediaUrl(destination.imagePath) } : null,
  });
}

export default async function DestinationPage({ params, searchParams }: Props) {
  await connection();
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const destination = await loadDestination(slug);
  if (!destination) notFound();
  const t = await getTranslations({ locale, namespace: "discovery.destination" });

  // Spec 0005 AC-24: `min` and `max` in the URL's `cur` (EGP without it); dropped without a fresh rate.
  const display = await displayContext();
  const price = priceFilter(scopedListingParams(await searchParams), display.fresh, display.chosen);
  const state = price.state;
  const trips = await loadVisibleTrips();
  const inScope = trips.filter((trip) => trip.destination.slug === slug);
  const matches = sortTrips(filterTrips(trips, state, price.bounds, slug), state.sort);
  const page = pageOf(matches, state.page, platform.listingPageSize);
  const basePath = `/destinations/${slug}`;
  if (page.outOfRange) {
    redirect(`${localePath(locale, basePath)}${listingQuery({ ...state, page: page.lastPage })}`);
  }
  const next = await loadCardDepartures(page.items.map((trip) => trip.id));
  const agencyCount = new Set(inScope.map((trip) => trip.agency.id)).size;
  // Spec 0018 AC-12: the Arabic name on Arabic pages where set.
  const name = destinationName(destination, locale);

  return (
    <>
      {/* Spec 0018 AC-5: the visible breadcrumb below, as structured data. */}
      <JsonLd
        nodes={[
          breadcrumbJsonLd(siteUrl(), [
            { name: t("home"), path: publicPath(locale, "/") },
            { name: name.text, path: publicPath(locale, basePath) },
          ]),
        ]}
      />
      <PublicHeader locale={locale} overlay />
      <main className="relative flex-1">
        {/* Spec 0013 round 4, AC-23: the browse page hero with the facts as one line, then the
            trips straight away. */}
        <PageHero
          id="destination-title"
          eyebrow={t("design.kicker")}
          imageSrc={destination.imagePath ? mediaUrl(destination.imagePath) : standIn.hero}
          credit={destination.imageCredit}
          parts={{ before: name.text }}
          breadcrumb={
            <nav aria-label={t("breadcrumb")}>
              <ol className="flex flex-wrap items-center justify-center gap-1.5 text-small text-ink-faint">
                <li>
                  {/* A 44px tap target (spec 0005 AC-18). */}
                  <Link
                    href="/"
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-pill px-2 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
                  >
                    {t("home")}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li aria-current="page" lang={name.lang} dir="auto" className="text-surface">
                  {name.text}
                </li>
              </ol>
            </nav>
          }
        >
          <p className="text-body text-ink-faint md:text-lead">
            {[
              t("count", { count: inScope.length, number: formatNumber(inScope.length, locale) }),
              t("facts.agenciesCount", {
                count: agencyCount,
                number: formatNumber(agencyCount, locale),
              }),
              t("facts.currencyValue"),
              t("facts.timesValue"),
            ].join(" · ")}
          </p>
        </PageHero>
        <div id="destination-trips" className="scroll-mt-5" />
        <ListingView
          locale={locale}
          state={state}
          basePath={basePath}
          formAction={localePath(locale, basePath)}
          heading={null}
          page={page}
          nextByTrip={next}
          destinations={destinationsWithTrips(trips)}
          currentDestination={slug}
          priceRange={priceRange(inScope)}
          priceForm={price.form}
          filterDropped={price.dropped}
          emptyScope={inScope.length === 0}
          emptyScopeMessage={{
            title: t("empty"),
            hint: t("emptyHint"),
            action: { href: "/trips", label: t("allTrips") },
          }}
        />
      </main>
      <PublicFooter locale={locale} destinations={destinationsWithTrips(trips)} />
      {/* Spec 0008 AC-3: the comparison bar, after the footer so its spacer keeps the end reachable. */}
      <CompareBar />
      <ListingViewed
        addressKey={`${slug}${listingQuery(state)}`}
        locale={locale}
        destination={slug}
        queryLength={Array.from(state.q).length}
        hasPrice={state.min !== null || state.max !== null}
        durationCount={state.dur.length}
        sort={state.sort}
        resultCount={page.total}
        page={state.page}
      />
    </>
  );
}
