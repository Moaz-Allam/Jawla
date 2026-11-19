import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HomepageViewed } from "@/components/discovery/discovery-events";
import {
  DestinationTiles,
  FeaturedTrips,
  HomeHero,
  HowBookingWorks,
  SupportBand,
  TrustSection,
} from "@/components/discovery/home-sections";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { routing } from "@/i18n/routing";
import { destinationsWithTrips, featuredRow, partnerAgencies } from "@/lib/discovery/home";
import { loadCardDepartures, loadHeroImagePath, loadVisibleTrips } from "@/lib/discovery/queries";
import { pageMetadata } from "@/lib/discovery/seo";
import { emailStatus } from "@/lib/email";
import { mediaUrl } from "@/lib/trips/media-url";

type Props = { params: Promise<{ locale: string }> };

// The home page (spec 0005 AC-9 to AC-12): hero with search, featured destinations, featured trips,
// how booking works, trust with the partner agencies, and support. A section with nothing to show is
// left out. Rendered on every request, so a featured change or an unpublish shows at once.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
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
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const [trips, heroImagePath] = await Promise.all([loadVisibleTrips(), loadHeroImagePath()]);
  const featured = featuredRow(trips, platform.homeFeaturedCount);
  const next = await loadCardDepartures(featured.map((trip) => trip.id));
  const destinations = destinationsWithTrips(trips).slice(0, platform.homeDestinationsMax);
  const emailOn = emailStatus().on;

  return (
    <>
      <PublicHeader locale={locale} currency nav />
      <main className="flex flex-1 flex-col gap-12 pb-12 lg:gap-16">
        <HomeHero locale={locale} heroImagePath={heroImagePath} />
        <DestinationTiles locale={locale} destinations={destinations} />
        <FeaturedTrips locale={locale} trips={featured} nextByTrip={next} />
        <HowBookingWorks locale={locale} emailOn={emailOn} />
        <TrustSection
          locale={locale}
          emailOn={emailOn}
          agencies={partnerAgencies(trips, locale, platform.partnerAgenciesMax)}
        />
        <SupportBand locale={locale} />
      </main>
      <PublicFooter locale={locale} />
      {/* Spec 0008 AC-3: the comparison bar, after the footer so its spacer keeps the end reachable. */}
      <CompareBar />
      <HomepageViewed locale={locale} />
    </>
  );
}
