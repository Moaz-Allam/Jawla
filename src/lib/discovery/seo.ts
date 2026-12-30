import type { Metadata, MetadataRoute } from "next";
import { type AppLocale, routing } from "@/i18n/routing";
import { agenciesFromTrips, sortAgencies } from "@/lib/agencies/listing";
import { LEGAL_EFFECTIVE_DATE, LEGAL_PATHS, TERMS_UPDATED_DATE } from "@/lib/legal/content";
import { previewImage, twitterCard } from "@/lib/seo/share-image";
import { localePath } from "@/lib/site";
import { destinationsWithTrips } from "./home";
import type { ListingTrip } from "./listing";
import { isFaceted, type ListingLink } from "./params";

// Search engine metadata for the discovery pages, the sitemap, and robots (spec 0005 AC-15). Paths
// are relative; the locale layout's `metadataBase` makes them absolute.

/** A public path in a language: the home page is "/" in English and "/ar" in Arabic. */
export function publicPath(locale: AppLocale, path: string): string {
  if (path === "/") return locale === routing.defaultLocale ? "/" : `/${locale}`;
  return localePath(locale, path);
}

/** AC-15: a searched, filtered, or sorted list is not indexed, nor is an empty destination page. */
export function listingIndexable(state: ListingLink, emptyDestination = false): boolean {
  return !isFaceted(state) && !emptyDestination;
}

export type PageMetadataInput = {
  locale: AppLocale;
  brandName: string;
  title: string;
  description: string;
  /** The path without a language prefix, for example "/trips". */
  path: string;
  /** The normalized query string of this page ("" or "?..."); the canonical is the page itself. */
  search: string;
  indexable: boolean;
  /** The page's own photo; without one the page shares the branded image (spec 0018 follow up). */
  ogImage: { url: string; width?: number; height?: number } | null;
};

export function pageMetadata(input: PageMetadataInput): Metadata {
  const en = `${publicPath("en", input.path)}${input.search}`;
  const ar = `${publicPath("ar", input.path)}${input.search}`;
  const own = input.locale === "ar" ? ar : en;
  const image = previewImage(input.ogImage, input.brandName);
  return {
    title: { absolute: input.title },
    description: input.description,
    alternates: { canonical: own, languages: { en, ar, "x-default": en } },
    openGraph: {
      type: "website",
      url: own,
      siteName: input.brandName,
      title: input.title,
      description: input.description,
      locale: input.locale === "ar" ? "ar_EG" : "en_US",
      images: [image],
    },
    twitter: twitterCard(image),
    robots: { index: input.indexable, follow: true },
  };
}

function newest(instants: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const instant of instants) {
    if (best === undefined || Date.parse(instant) > Date.parse(best)) best = instant;
  }
  return best;
}

/**
 * AC-15: home, the listing, every destination with a visible trip, every visible trip, and the terms
 * and privacy pages, each in both languages with alternates. A destination's last modified time is its newest trip's.
 * Spec 0006 AC-12: also the agency list and every agency with a visible trip, dated by its newest
 * visible trip (profile edits do not move it: `agencies.updated_at` is not public).
 */
export function sitemapEntries(trips: readonly ListingTrip[], base: URL): MetadataRoute.Sitemap {
  const entries: MetadataRoute.Sitemap = [];
  const add = (path: string, lastModified: string | undefined) => {
    const en = new URL(publicPath("en", path), base).toString();
    const ar = new URL(publicPath("ar", path), base).toString();
    for (const url of [en, ar]) {
      entries.push({
        url,
        lastModified,
        alternates: { languages: { en, ar } },
      });
    }
  };
  const latest = newest(trips.map((trip) => trip.updatedAt));
  add("/", latest);
  add("/trips", latest);
  add("/agencies", latest);
  // Spec 0013: the destinations index, About, and Contact pages.
  add("/destinations", latest);
  add("/about", undefined);
  add("/contact", undefined);
  for (const destination of destinationsWithTrips(trips)) {
    const own = trips.filter((trip) => trip.destination.id === destination.id);
    add(`/destinations/${destination.slug}`, newest(own.map((trip) => trip.updatedAt)));
  }
  for (const agency of sortAgencies(agenciesFromTrips(trips), "en")) {
    add(`/agencies/${agency.slug}`, agency.lastModified);
  }
  for (const trip of trips) add(`/trips/${trip.slug}`, trip.updatedAt);
  add(LEGAL_PATHS.terms, TERMS_UPDATED_DATE);
  add(LEGAL_PATHS.privacy, LEGAL_EFFECTIVE_DATE);
  add(LEGAL_PATHS.cancellation, LEGAL_EFFECTIVE_DATE);
  return entries;
}

/** Staff, checkout, booking, and API paths are never crawled, in either language. */
export const DISALLOWED_PATHS = [
  "/admin",
  "/staff",
  "/login",
  "/portal",
  "/account",
  "/access-disabled",
  "/checkout",
  "/bookings",
  "/custom-trips",
  "/api",
] as const;

export function robotsRules(base: URL): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: DISALLOWED_PATHS.flatMap((path) => [path, `/ar${path}`]),
      },
    ],
    sitemap: new URL("/sitemap.xml", base).toString(),
  };
}
