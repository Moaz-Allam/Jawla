import type { Metadata } from "next";
import { CompareBar } from "@/components/compare/compare-bar";
import { getImageProps } from "next/image";
import { RelatedTrips } from "@/components/discovery/related-trips";
import { PublicFooter } from "@/components/public/public-footer";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { PublicHeader } from "@/components/public/public-header";
import { JsonLd } from "@/components/seo/json-ld";
import { TripReviews } from "@/components/reviews/trip-reviews";
import { TripPageView } from "@/components/trips/trip-page-view";
import { TripViewed } from "@/components/trips/trip-viewed";
import { brand } from "@/config/brand";
import { turnstileSiteKey } from "@/lib/bookings/turnstile";
import { type PublicDeparture, publicTripDepartures } from "@/lib/departures/queries";
import { type AppLocale, routing } from "@/i18n/routing";
import { destinationName, tripText } from "@/lib/discovery/localized";
import { publicPath } from "@/lib/discovery/seo";
import {
  type PublicReview,
  type Rating,
  reviewsEnabled,
  TRIP_REVIEWS_PAGE,
  tripRatings,
  tripReviews,
} from "@/lib/reviews/queries";
import { loadPriceRates } from "@/lib/fx/display";
import { breadcrumbJsonLd, tripJsonLd } from "@/lib/seo/json-ld";
import { siteUrl } from "@/lib/site";
import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";
import { createPublicClient } from "@/lib/supabase/public";
import { galleryOrder } from "@/lib/trips/content";
import { mediaUrl } from "@/lib/trips/media-url";
import { firstSrcSetUrl, tripMetadata, tripPath } from "@/lib/trips/metadata";
import { logger } from "@/lib/observability/logger";
import { loadTripPage, type TripPage as TripPageData } from "@/lib/trips/queries";

type Props = { params: Promise<{ locale: string; slug: string }> };

// Public trip page (spec 0003 AC-10 to AC-14). Read as `anon` through a client that never sends a
// session, so RLS shows only published trips of active agencies; anything else is the localized 404.
// Cached (owner 2026-12-17, Vercel CPU): each trip page is built on its first visit, then served from
// the cache and rebuilt at most hourly, and at once when staff change a trip, its photos, departures,
// or agency (their actions revalidate every customer page), so an unpublish is a 404 at once. Seat
// counts are never on the page: the date picker fetches them live (`/api/trips/[tripId]/departures`),
// and holds and payments check them in the database (rule 1).

/** No trip page is built ahead; each is built and cached on its first visit. */
export function generateStaticParams(): { slug: string }[] {
  return [];
}

const loadPublicTrip = cache(async (slug: string) => {
  if (slug.length > SLUG_MAX || !SLUG_PATTERN.test(slug)) return null;
  return loadTripPage(createPublicClient(), { slug });
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const trip = await loadPublicTrip(slug);
  if (!trip) return {};

  const cover = galleryOrder(trip.media).find((item) => item.kind === "photo");
  const ogHeight = cover ? Math.round((1200 * cover.height) / cover.width) : 0;
  const ogUrl = cover
    ? firstSrcSetUrl(
        getImageProps({ src: mediaUrl(cover.storage_path), alt: "", width: 1200, height: ogHeight })
          .props.srcSet,
      )
    : null;

  // Spec 0018 AC-13: the Arabic title and summary on Arabic pages where set.
  const text = tripText(trip, locale);
  return tripMetadata({
    title: text.title.text,
    summary: text.summary?.text ?? null,
    slug: trip.slug,
    locale,
    brandName: brand.name[locale],
    ogImage: ogUrl ? { url: ogUrl, height: ogHeight } : null,
  });
}

/**
 * Spec 0018 AC-2 to AC-5: the trip, its breadcrumb, and its videos, built from the same `trip` and
 * `departures` the page renders (rule 2), so the offer price is the shown price.
 */
async function tripStructuredData(
  trip: TripPageData,
  departures: readonly PublicDeparture[],
  locale: AppLocale,
  rating: Rating | null,
) {
  const base = siteUrl();
  const t = await getTranslations({ locale, namespace: "trip" });
  return [
    ...tripJsonLd({
      base,
      locale,
      brandName: brand.name[locale],
      toUrl: mediaUrl,
      trip,
      departures,
      rating,
      rates: await loadPriceRates(),
    }),
    breadcrumbJsonLd(base, [
      { name: t("breadcrumb.home"), path: publicPath(locale, "/") },
      {
        name: destinationName(trip.destination, locale).text,
        path: publicPath(locale, `/destinations/${trip.destination.slug}`),
      },
      { name: tripText(trip, locale).title.text, path: tripPath(trip.slug, locale) },
    ]),
  ];
}

/**
 * Spec 0022 AC-6, AC-9: the rating and the first page of reviews, or null while reviews are off (no
 * section, no markup). A failed read leaves the section out rather than failing the trip page.
 */
async function loadTripReviews(
  tripId: string,
): Promise<{ rating: Rating | null; first: PublicReview[]; more: boolean } | null> {
  try {
    if (!(await reviewsEnabled())) return null;
    const [ratings, rows] = await Promise.all([
      tripRatings([tripId]),
      tripReviews(tripId, { limit: TRIP_REVIEWS_PAGE + 1, offset: 0 }),
    ]);
    return {
      rating: ratings.get(tripId) ?? null,
      first: rows.slice(0, TRIP_REVIEWS_PAGE),
      more: rows.length > TRIP_REVIEWS_PAGE,
    };
  } catch (error) {
    logger.warn("trip.reviews_read_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}

export default async function TripPage({ params }: Props) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const trip = await loadPublicTrip(slug);
  if (!trip) notFound();
  const departures = await publicTripDepartures(trip.id);
  // A deployment without Turnstile keys keeps Reserve Now closed (spec 0004 AC-35, owner step S10).
  const siteKey = turnstileSiteKey();
  const reviews = await loadTripReviews(trip.id);
  const structuredData = await tripStructuredData(
    trip,
    departures,
    locale,
    reviews?.rating ?? null,
  );
  const useArabicName = locale === "ar" && trip.agency.name_ar !== null;

  return (
    <>
      <JsonLd nodes={structuredData} />
      <PublicHeader locale={locale} />
      <main>
        <TripPageView
          trip={trip}
          locale={locale}
          departures={departures}
          checkout={siteKey ? { siteKey } : null}
          reviews={
            reviews && (
              <TripReviews
                tripId={trip.id}
                locale={locale}
                agencyName={{
                  text: useArabicName ? trip.agency.name_ar! : trip.agency.name,
                  lang: useArabicName ? "ar" : "en",
                }}
                rating={reviews.rating}
                reviews={reviews.first}
                more={reviews.more}
              />
            )
          }
        />
        <RelatedTrips locale={locale} tripId={trip.id} destination={trip.destination} />
      </main>
      {/* Spec 0013: the footer, with room for the phone Reserve bar under it. */}
      <div className="pb-28 lg:pb-0">
        <PublicFooter locale={locale} />
      </div>
      <TripViewed tripId={trip.id} slug={trip.slug} locale={locale} />
      {/* Spec 0008 AC-3: from 1024 pixels; below it the Reserve bar carries a Compare row. */}
      <CompareBar variant="trip" />
    </>
  );
}
