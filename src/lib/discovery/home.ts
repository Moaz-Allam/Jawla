import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { localeTag } from "@/lib/trips/format";
import { type ListingTrip, newestFirst } from "./listing";

// Home page rows and destination chips derived from the visible trips (spec 0005 AC-5, AC-10 to
// AC-12). Orders are alphabetical or by publish time, never a ranking (rule 2).

/** AC-10: visible flagged trips first, newest first, then the newest unflagged ones to fill the row. */
export function featuredRow(
  trips: readonly ListingTrip[],
  count: number = platform.homeFeaturedCount,
): ListingTrip[] {
  const flagged = trips.filter((trip) => trip.isFeatured).sort(newestFirst);
  const rest = trips.filter((trip) => !trip.isFeatured).sort(newestFirst);
  return [...flagged, ...rest].slice(0, count);
}

export type DestinationSummary = {
  id: string;
  slug: string;
  name: string;
  tripCount: number;
  /** The destination's own image, else the cover of its newest visible trip, else null. */
  imagePath: string | null;
};

/** AC-5, AC-11: destinations with at least one visible trip, alphabetical by name. */
export function destinationsWithTrips(trips: readonly ListingTrip[]): DestinationSummary[] {
  const byId = new Map<string, { summary: DestinationSummary; newest: ListingTrip }>();
  for (const trip of trips) {
    const entry = byId.get(trip.destination.id);
    if (!entry) {
      byId.set(trip.destination.id, {
        summary: {
          id: trip.destination.id,
          slug: trip.destination.slug,
          name: trip.destination.name,
          tripCount: 1,
          imagePath: trip.destination.imagePath,
        },
        newest: trip,
      });
      continue;
    }
    entry.summary.tripCount += 1;
    if (newestFirst(trip, entry.newest) < 0) entry.newest = trip;
  }
  return [...byId.values()]
    .map(({ summary, newest }) => ({
      ...summary,
      imagePath: summary.imagePath ?? newest.cover?.path ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export function agencyDisplayName(
  agency: Pick<ListingTrip["agency"], "name" | "nameAr">,
  locale: AppLocale,
): string {
  return locale === "ar" && agency.nameAr ? agency.nameAr : agency.name;
}

export type PartnerAgency = {
  id: string;
  /** Spec 0006 AC-6: each item links to `/agencies/<slug>`. */
  slug: string;
  name: string;
  logoPath: string | null;
  tagline: string | null;
  /** Spec 0006 slice 08b, AC-18: the plain Verified Provider mark. */
  verifiedAt: string | null;
};

/** AC-12: active agencies with a visible trip, alphabetical by the name shown on the page. */
export function partnerAgencies(
  trips: readonly ListingTrip[],
  locale: AppLocale,
  max: number = platform.partnerAgenciesMax,
): PartnerAgency[] {
  const byId = new Map<string, PartnerAgency>();
  for (const trip of trips) {
    if (byId.has(trip.agency.id)) continue;
    byId.set(trip.agency.id, {
      id: trip.agency.id,
      slug: trip.agency.slug,
      name: agencyDisplayName(trip.agency, locale),
      logoPath: trip.agency.logoPath,
      tagline: trip.agency.tagline,
      verifiedAt: trip.agency.verifiedAt,
    });
  }
  return [...byId.values()]
    .sort((a, b) => a.name.localeCompare(b.name, localeTag(locale)))
    .slice(0, max);
}

/** Up to two first letters for a tile without a logo ("Nile Cruises" → "NC"). */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}
