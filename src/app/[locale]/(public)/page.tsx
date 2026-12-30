import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { CustomTripsEntry } from "@/components/custom-trips/entry";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HomepageViewed } from "@/components/discovery/discovery-events";
import {
  DestinationTiles,
  FeaturedTrips,
  HomeHero,
  SupportBand,
} from "@/components/discovery/home-sections";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { JsonLd } from "@/components/seo/json-ld";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { AgencySpotlightSection } from "@/components/public/story-sections";
import {
  agencySpotlights,
  destinationsWithTrips,
  featuredRow,
  homeDestinations,
} from "@/lib/discovery/home";
import {
  loadCardDepartures,
  loadDestinations,
  loadHeroImagePath,
  loadVisibleTrips,
} from "@/lib/discovery/queries";
import { pageMetadata } from "@/lib/discovery/seo";
import { homeJsonLd } from "@/lib/seo/json-ld";
import { siteUrl } from "@/lib/site";
import { mediaUrl } from "@/lib/trips/media-url";

type Props = { params: Promise<{ locale: string }> };

// The home page (spec 0005 AC-9 to AC-12, order from spec 0013 round 4, AC-21, trimmed by the owner on
// 2026-12-05, destinations first from spec 0019 AC-3): hero with search, destinations, featured
// trips, the agencies, and support (only with a number). A section with nothing to show is left out.
// Cached (owner 2026-12-17, Vercel CPU): rebuilt at most hourly (the public layout's `revalidate`),
// and at once when staff change what it shows (their actions revalidate every customer page).

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "discovery.home" });
  const tHome = await getTranslations({ locale, namespace: "home" });
  const hero = await loadHeroImagePath();
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { brand: brand.name[locale] }),
    description: `${tHome("tagline")} ${t("supporting")}`,
    path: "/",
    search: "",
    indexable: true,
    ogImage: hero ? { url: mediaUrl(hero) } : null,
  });
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const [trips, heroImagePath, destinationRecords] = await Promise.all([
    loadVisibleTrips(),
    loadHeroImagePath(),
    loadDestinations(),
  ]);
  const featured = featuredRow(trips, platform.homeFeaturedCount);
  const next = await loadCardDepartures(featured.map((trip) => trip.id));
  const allDestinations = destinationsWithTrips(trips);
  // Owner 2026-12-22: every destination on the home page, also those with no trip yet.
  const destinations = homeDestinations(destinationRecords, trips).slice(
    0,
    platform.homeDestinationsMax,
  );
  const spotlightAgencies = agencySpotlights(trips, locale, platform.homeAgenciesMax);
  // The admin's hero photo first; without one the hero shows the owner's photo.
  const heroSrc = heroImagePath ? mediaUrl(heroImagePath) : null;

  return (
    <>
      {/* Spec 0013 AC-6: the header sits over the hero photo. */}
      {/* Spec 0018 AC-1: Leal and its site, for brand searches. */}
      <JsonLd
        nodes={homeJsonLd({
          base: siteUrl(),
          locale,
          brandName: brand.name[locale],
          sameAs: brand.sameAs,
        })}
      />
      <PublicHeader locale={locale} overlay />
      <main className="relative flex flex-1 flex-col">
        {/* Spec 0013 round 4, AC-21: a marketplace order. Search, then trips to book, then where to
            go, then who runs the trips. */}
        <HomeHero locale={locale} heroImageSrc={heroSrc} />
        {/* Spec 0019 AC-3 (owner 2026-12-10): destinations right after the hero. */}
        <DestinationTiles locale={locale} destinations={destinations} />
        <FeaturedTrips locale={locale} trips={featured} nextByTrip={next} />
        <CustomTripsEntry
          locale={locale}
          className="flex w-full justify-center px-5 pb-20 md:px-7.5 md:pb-30"
        />
        <AgencySpotlightSection locale={locale} agencies={spotlightAgencies} />
        <SupportBand
          locale={locale}
          wrapperClassName="flex w-full justify-center bg-peach px-5 py-10 md:px-7.5 md:py-16"
        />
      </main>
      {/* Owner 2026-12-05: the footer photo fades from the peach agencies band above it. */}
      <PublicFooter locale={locale} destinations={allDestinations} fade="peach" />
      {/* Spec 0008 AC-3: the comparison bar, after the footer so its spacer keeps the end reachable. */}
      <CompareBar />
      <HomepageViewed locale={locale} />
    </>
  );
}
