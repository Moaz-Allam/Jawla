import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { ListingViewed } from "@/components/discovery/discovery-events";
import { ListingView } from "@/components/discovery/listing-view";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { ChevronEndIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { displayContext } from "@/lib/fx/display";
import { priceFilter } from "@/lib/fx/filter";
import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";
import { destinationsWithTrips } from "@/lib/discovery/home";
import { filterTrips, pageOf, priceRange, sortTrips } from "@/lib/discovery/listing";
import { listingQuery, parseListingParams, type SearchParams } from "@/lib/discovery/params";
import { loadCardDepartures, loadDestinations, loadVisibleTrips } from "@/lib/discovery/queries";
import { listingIndexable, pageMetadata } from "@/lib/discovery/seo";
import { localePath } from "@/lib/site";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";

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
  const state = parseListingParams(await searchParams);
  const trips = await loadVisibleTrips();
  const empty = !trips.some((trip) => trip.destination.slug === slug);
  const t = await getTranslations({ locale, namespace: "discovery.destination" });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { name: destination.name, brand: brand.name[locale] }),
    description: t("metaDescription", { name: destination.name }),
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
  const price = priceFilter(parseListingParams(await searchParams), display.fresh, display.chosen);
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

  return (
    <>
      <PublicHeader locale={locale} search="icon" currency nav />
      <main className="flex-1">
        <section
          aria-labelledby="destination-title"
          className={`relative isolate overflow-hidden ${destination.imagePath ? "bg-ink" : "bg-primary"}`}
        >
          {destination.imagePath && (
            <>
              <Image
                src={mediaUrl(destination.imagePath)}
                alt=""
                fill
                sizes="100vw"
                preload
                fetchPriority="high"
                className="-z-10 object-cover"
              />
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-ink/70" />
            </>
          )}
          <div className="mx-auto flex max-w-page flex-col gap-3 px-4 pb-8 pt-5 text-surface lg:px-6 lg:pb-12 lg:pt-8">
            <nav aria-label={t("breadcrumb")}>
              <ol className="flex flex-wrap items-center gap-1.5 text-small">
                <li>
                  {/* A 44px tap target (AC-18); the negative margins keep the banner's height. */}
                  <Link
                    href="/"
                    className="-my-3.5 inline-flex min-h-11 min-w-11 items-center rounded-control underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
                  >
                    {t("home")}
                  </Link>
                </li>
                <li aria-hidden="true">
                  <ChevronEndIcon className="size-4" />
                </li>
                <li aria-current="page" lang="en">
                  {destination.name}
                </li>
              </ol>
            </nav>
            <h1 id="destination-title" className="text-h1 font-bold md:text-h1-lg">
              <span lang="en" dir="ltr">
                {destination.name}
              </span>
            </h1>
            <p className="text-body">
              {t("count", { count: inScope.length, number: formatNumber(inScope.length, locale) })}
            </p>
          </div>
        </section>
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
      <PublicFooter locale={locale} />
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
