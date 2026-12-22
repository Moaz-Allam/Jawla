import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { localeTag } from "@/lib/trips/format";
import { durationBucket, type ListingTrip, newestFirst, type PhotoCredit } from "./listing";
import type { DurationBucket } from "./params";
import type { DestinationRecord } from "./queries";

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
  /** Spec 0018 AC-12. */
  nameAr: string | null;
  tripCount: number;
  /** The destination's own image, else the cover of its newest visible trip, else null. */
  imagePath: string | null;
  /** Spec 0026: the own image's credit; null for a trip cover or an image without one. */
  imageCredit: PhotoCredit | null;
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
          nameAr: trip.destination.nameAr,
          tripCount: 1,
          imagePath: trip.destination.imagePath,
          imageCredit: trip.destination.imagePath ? trip.destination.imageCredit : null,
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

/**
 * Owner 2026-12-22: the home page shows every destination, also one with no visible trip yet
 * (its tile reads "No trips yet"). Destinations with trips come first, then the rest; each group
 * alphabetical, never a ranking (rule 2). Counts and fallback photos come from `destinationsWithTrips`.
 */
export function homeDestinations(
  destinations: readonly DestinationRecord[],
  trips: readonly ListingTrip[],
): DestinationSummary[] {
  const withTrips = destinationsWithTrips(trips);
  const listed = new Set(withTrips.map((summary) => summary.id));
  const empty = destinations
    .filter((destination) => !listed.has(destination.id))
    .map((destination) => ({
      id: destination.id,
      slug: destination.slug,
      name: destination.name,
      nameAr: destination.nameAr,
      tripCount: 0,
      imagePath: destination.imagePath,
      imageCredit: destination.imagePath ? destination.imageCredit : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  return [...withTrips, ...empty];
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

/**
 * Spec 0013: the home "in numbers" band. Every figure is counted from the visible trips (rule 2:
 * nothing invented); no traveller counts, ratings, or years in business.
 */
export type HomeNumbers = {
  trips: number;
  agencies: number;
  destinations: number;
  verifiedAgencies: number;
};

export function homeNumbers(trips: readonly ListingTrip[]): HomeNumbers {
  const agencies = new Map<string, boolean>();
  const destinations = new Set<string>();
  for (const trip of trips) {
    agencies.set(trip.agency.id, trip.agency.verifiedAt !== null);
    destinations.add(trip.destination.id);
  }
  return {
    trips: trips.length,
    agencies: agencies.size,
    destinations: destinations.size,
    verifiedAgencies: [...agencies.values()].filter(Boolean).length,
  };
}

/** Spec 0013: an agency in the home spotlight, with its trip count and newest trip cover. */
export type AgencySpotlight = PartnerAgency & {
  tripCount: number;
  officeArea: string | null;
  coverPath: string | null;
};

/**
 * The agencies spotlight: verified agencies first, then by visible trips, then by name. No rating or
 * "top rated" order exists (rule 2: nothing invented), so the order says only what the data says.
 */
export function agencySpotlights(
  trips: readonly ListingTrip[],
  locale: AppLocale,
  max: number,
): AgencySpotlight[] {
  const byId = new Map<string, { spot: AgencySpotlight; newest: ListingTrip }>();
  for (const trip of trips) {
    const entry = byId.get(trip.agency.id);
    if (!entry) {
      byId.set(trip.agency.id, {
        spot: {
          id: trip.agency.id,
          slug: trip.agency.slug,
          name: agencyDisplayName(trip.agency, locale),
          logoPath: trip.agency.logoPath,
          tagline: trip.agency.tagline,
          verifiedAt: trip.agency.verifiedAt,
          officeArea: trip.agency.officeArea,
          tripCount: 1,
          coverPath: null,
        },
        newest: trip,
      });
      continue;
    }
    entry.spot.tripCount += 1;
    if (newestFirst(trip, entry.newest) < 0) entry.newest = trip;
  }
  return [...byId.values()]
    .map(({ spot, newest }) => ({ ...spot, coverPath: newest.cover?.path ?? null }))
    .sort(
      (a, b) =>
        Number(b.verifiedAt !== null) - Number(a.verifiedAt !== null) ||
        b.tripCount - a.tripCount ||
        a.name.localeCompare(b.name, localeTag(locale)),
    )
    .slice(0, max);
}

/** Spec 0013: visible trips per duration bucket, for the destinations page's "explore by length". */
export function tripLengthCounts(trips: readonly ListingTrip[]): Record<DurationBucket, number> {
  const counts: Record<DurationBucket, number> = { under4: 0, half: 0, full: 0, multi: 0 };
  for (const trip of trips) {
    const bucket = durationBucket(trip);
    if (bucket) counts[bucket] += 1;
  }
  return counts;
}
