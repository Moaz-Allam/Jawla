import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { CustomTripsEntry } from "@/components/custom-trips/entry";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ListingViewed } from "@/components/discovery/discovery-events";
import { ListingView } from "@/components/discovery/listing-view";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { SupportBand } from "@/components/discovery/home-sections";
import { PageHero } from "@/components/public/story-sections";
import { brandPhotos } from "@/config/brand-photos";
import { mediaUrl } from "@/lib/trips/media-url";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { displayContext } from "@/lib/fx/display";
import { priceFilter } from "@/lib/fx/filter";
import { destinationsWithTrips } from "@/lib/discovery/home";
import { filterTrips, pageOf, priceRange, sortTrips } from "@/lib/discovery/listing";
import { listingQuery, parseListingParams, type SearchParams } from "@/lib/discovery/params";
import { loadCardDepartures, loadVisibleTrips } from "@/lib/discovery/queries";
import { listingIndexable, pageMetadata } from "@/lib/discovery/seo";
import { localePath } from "@/lib/site";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
};

// The trips listing (spec 0005 AC-1 to AC-7, AC-15 to AC-17): every visible trip, searched,
// filtered, sorted, and paged in application code over one anonymous read. Rendered on every
// request, so an unpublish or a sold out date shows at once.

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const state = parseListingParams(await searchParams);
  const t = await getTranslations({ locale, namespace: "discovery.listing" });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { brand: brand.name[locale] }),
    description: t("metaDescription"),
    path: "/trips",
    search: listingQuery(state),
    indexable: listingIndexable(state),
    ogImage: null,
  });
}

export default async function TripsPage({ params, searchParams }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "discovery.listing" });

  // Spec 0005 AC-24: `min` and `max` in the URL's `cur` (EGP without it); dropped without a fresh rate.
  const display = await displayContext();
  const trips = await loadVisibleTrips();
  const destinations = destinationsWithTrips(trips);
  const parsed = parseListingParams(await searchParams);
  // Spec 0013 round 4, AC-22: a chip for a destination with no visible trip is ignored.
  const dest = destinations.some((d) => d.slug === parsed.dest) ? parsed.dest : null;
  const price = priceFilter({ ...parsed, dest }, display.fresh, display.chosen);
  const state = price.state;
  const matches = sortTrips(filterTrips(trips, state, price.bounds, dest), state.sort);
  const page = pageOf(matches, state.page, platform.listingPageSize);
  if (page.outOfRange) {
    redirect(`${localePath(locale, "/trips")}${listingQuery({ ...state, page: page.lastPage })}`);
  }
  const next = await loadCardDepartures(page.items.map((trip) => trip.id));
  const heroCover = trips.find((trip) => trip.cover)?.cover?.path ?? null;

  return (
    <>
      {/* Spec 0013: the reference's tours page: photo hero, the list, then a "can't find it" band. */}
      <PublicHeader locale={locale} overlay />
      <main className="relative flex-1">
        <PageHero
          id="trips-title"
          eyebrow={t("design.eyebrow")}
          imageSrc={heroCover ? mediaUrl(heroCover) : brandPhotos.tripsHero}
          intro={t("intro")}
          parts={{ before: t("design.title.before"), accent: t("design.title.accent") }}
        />
        <ListingView
          locale={locale}
          state={state}
          basePath="/trips"
          formAction={localePath(locale, "/trips")}
          heading={null}
          page={page}
          nextByTrip={next}
          destinations={destinations}
          currentDestination={dest}
          destinationChips="filter"
          priceRange={priceRange(
            dest ? trips.filter((trip) => trip.destination.slug === dest) : trips,
          )}
          priceForm={price.form}
          filterDropped={price.dropped}
          emptyScope={trips.length === 0}
          emptyScopeMessage={{ title: t("noTrips"), hint: t("noTripsHint") }}
        />
        <CustomTripsEntry
          locale={locale}
          className="flex w-full justify-center px-5 pb-10 md:px-7.5"
        />
        <div className="flex w-full justify-center px-5 pb-20 md:px-7.5 xl:pb-45">
          <SupportBand locale={locale} tone="blush" />
        </div>
      </main>
      <PublicFooter locale={locale} />
      {/* Spec 0008 AC-3: the comparison bar, after the footer so its spacer keeps the end reachable. */}
      <CompareBar />
      <ListingViewed
        addressKey={listingQuery(state)}
        locale={locale}
        destination={dest}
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
