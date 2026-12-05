import type { AppLocale } from "@/i18n/routing";
import { agencyDisplayName } from "@/lib/discovery/home";
import { type ListingTrip, newestFirst } from "@/lib/discovery/listing";
import { localeTag } from "@/lib/trips/format";

// The agency list as pure functions over the visible trips (spec 0006 decision: derived from the one
// anonymous read the discovery pages use, no new definer function). Row level security already
// decided which trips, and so which agencies, are in the array; nothing here can widen it.

export type AgencySummary = {
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  logoPath: string | null;
  tagline: string | null;
  officeArea: string | null;
  /** Slice 08b, AC-18: the Verified Provider mark shows while this is set. */
  verifiedAt: string | null;
  /** The agency's visible trips (AC-2). */
  tripCount: number;
  /** The newest update among those trips (AC-12, sitemap). */
  lastModified: string;
  /**
   * The card photo (owner 2026-12-05): the cover of the agency's newest visible trip that has one,
   * else null (the card then shows the logo on a tint). A real trip photo, never a stand in.
   */
  coverPath: string | null;
};

function newer(a: string, b: string): boolean {
  return Date.parse(a) > Date.parse(b);
}

/** AC-1: every agency with at least one visible trip, once, with its visible trip count. */
export function agenciesFromTrips(trips: readonly ListingTrip[]): AgencySummary[] {
  const byId = new Map<string, AgencySummary>();
  const coverTrip = new Map<string, ListingTrip>();
  for (const trip of trips) {
    if (trip.cover) {
      const current = coverTrip.get(trip.agency.id);
      if (!current || newestFirst(trip, current) < 0) coverTrip.set(trip.agency.id, trip);
    }
    const entry = byId.get(trip.agency.id);
    if (entry) {
      entry.tripCount += 1;
      if (newer(trip.updatedAt, entry.lastModified)) entry.lastModified = trip.updatedAt;
      continue;
    }
    byId.set(trip.agency.id, {
      id: trip.agency.id,
      slug: trip.agency.slug,
      name: trip.agency.name,
      nameAr: trip.agency.nameAr,
      logoPath: trip.agency.logoPath,
      tagline: trip.agency.tagline,
      officeArea: trip.agency.officeArea,
      verifiedAt: trip.agency.verifiedAt,
      tripCount: 1,
      lastModified: trip.updatedAt,
      coverPath: null,
    });
  }
  return [...byId.values()].map((agency) => ({
    ...agency,
    coverPath: coverTrip.get(agency.id)?.cover?.path ?? null,
  }));
}

/** AC-1: alphabetical by the name shown on the page, in that language's order; ties by slug. */
export function sortAgencies(
  agencies: readonly AgencySummary[],
  locale: AppLocale,
): AgencySummary[] {
  const collator = new Intl.Collator(localeTag(locale));
  return [...agencies].sort(
    (a, b) =>
      collator.compare(agencyDisplayName(a, locale), agencyDisplayName(b, locale)) ||
      (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );
}

/** AC-3: every word appears, ignoring case, in the name, the Arabic name, the title, or the area. */
export function matchesAgencySearch(agency: AgencySummary, words: readonly string[]): boolean {
  if (words.length === 0) return true;
  const fields = [
    agency.name,
    agency.nameAr ?? "",
    agency.tagline ?? "",
    agency.officeArea ?? "",
  ].map((field) => field.toLowerCase());
  return words.every((word) => fields.some((field) => field.includes(word)));
}

export type AgencyListFilters = {
  /** Only agencies with a visible trip to this destination slug (owner 2026-12-05). */
  dest?: string | null;
  /** Only agencies that show the Verified Provider mark (owner 2026-12-05). */
  verified?: boolean;
};

/**
 * AC-1, AC-3: the agencies matching the search words and filters, in list order. A destination
 * filter keeps an agency's full visible trip count: it narrows which agencies show, not their cards.
 */
export function agencyList(
  trips: readonly ListingTrip[],
  words: readonly string[],
  locale: AppLocale,
  filters: AgencyListFilters = {},
): AgencySummary[] {
  const { dest = null, verified = false } = filters;
  const atDest =
    dest === null
      ? null
      : new Set(trips.filter((trip) => trip.destination.slug === dest).map((t) => t.agency.id));
  return sortAgencies(
    agenciesFromTrips(trips).filter(
      (agency) =>
        (atDest === null || atDest.has(agency.id)) &&
        (!verified || agency.verifiedAt !== null) &&
        matchesAgencySearch(agency, words),
    ),
    locale,
  );
}
