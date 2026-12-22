import type { DurationBucket, ListingState, SortKey } from "./params";
import { matchesWords } from "./search-text";

// The listing as pure functions over the visible trips (spec 0005, decision: one anonymous read,
// filtered in TypeScript). Row level security already decided which trips are in the array; nothing
// here can widen it.

export type ListingTrip = {
  id: string;
  slug: string;
  title: string;
  /** Spec 0018 AC-12: optional Arabic forms for Arabic pages (`tripText`). */
  titleAr: string | null;
  summary: string | null;
  summaryAr: string | null;
  /**
   * The price the card shows, filters, and sorts on: since spec 0024 the lowest open date's adult
   * price (dates may have their own), else the trip's.
   */
  pricePiasters: number;
  /** Spec 0024: open dates' prices differ, so the card reads "From". */
  priceFrom?: boolean;
  childPricePiasters: number | null;
  durationHours: number | null;
  durationDays: number | null;
  durationNights: number | null;
  hasMandatoryFees: boolean;
  isFeatured: boolean;
  firstPublishedAt: string;
  updatedAt: string;
  agency: {
    id: string;
    /** Spec 0006 AC-10: the agency pages link and list from this array. */
    slug: string;
    name: string;
    nameAr: string | null;
    logoPath: string | null;
    tagline: string | null;
    officeArea: string | null;
    /** Spec 0006 slice 08b, AC-18: set while the agency is Verified; drives the mark, never shown. */
    verifiedAt: string | null;
  };
  destination: {
    id: string;
    slug: string;
    name: string;
    /** Spec 0018 AC-12: the optional Arabic name (`destinationName`). */
    nameAr: string | null;
    imagePath: string | null;
    /** Spec 0026: the credit for the destination's own image, null when it has none. */
    imageCredit: PhotoCredit | null;
  };
  cover: { path: string; caption: string | null } | null;
};

/** Spec 0026: a photo's credit line (plain text) and an optional https link to its source page. */
export type PhotoCredit = { text: string; url: string | null };

/** Spec 0026: the credit columns of a destination row, or null when no credit is set. */
export function photoCredit(text: string | null, url: string | null): PhotoCredit | null {
  return text ? { text, url } : null;
}

/** Inclusive price bounds in piasters; null means open on that side. */
export type PiasterBounds = { min: number | null; max: number | null };

/** AC-5: whole EGP bounds as piasters (06a; the display currency turns its own bounds into these). */
export function egpBounds(state: Pick<ListingState, "min" | "max">): PiasterBounds {
  return {
    min: state.min === null ? null : state.min * 100,
    max: state.max === null ? null : state.max * 100,
  };
}

/** AC-5: hours below 4, 4 to 8 inclusive, above 8, or stored as days and nights. */
export function durationBucket(
  trip: Pick<ListingTrip, "durationHours" | "durationDays">,
): DurationBucket | null {
  if (trip.durationHours !== null) {
    if (trip.durationHours < 4) return "under4";
    if (trip.durationHours <= 8) return "half";
    return "full";
  }
  return trip.durationDays !== null ? "multi" : null;
}

/**
 * AC-4: every word appears in at least one of title, summary, destination, agency, in English or
 * Arabic (owner 2026-12-21: the Arabic title, summary, and destination name count too), folded.
 */
export function matchesSearch(trip: ListingTrip, words: readonly string[]): boolean {
  return matchesWords(
    [
      trip.title,
      trip.titleAr,
      trip.summary,
      trip.summaryAr,
      trip.destination.name,
      trip.destination.nameAr,
      trip.agency.name,
      trip.agency.nameAr,
    ],
    words,
  );
}

export function filterTrips(
  trips: readonly ListingTrip[],
  state: Pick<ListingState, "words" | "dur">,
  bounds: PiasterBounds,
  destinationSlug: string | null = null,
): ListingTrip[] {
  return trips.filter((trip) => {
    if (destinationSlug !== null && trip.destination.slug !== destinationSlug) return false;
    if (!matchesSearch(trip, state.words)) return false;
    if (bounds.min !== null && trip.pricePiasters < bounds.min) return false;
    if (bounds.max !== null && trip.pricePiasters > bounds.max) return false;
    if (state.dur.length > 0) {
      const bucket = durationBucket(trip);
      if (bucket === null || !state.dur.includes(bucket)) return false;
    }
    return true;
  });
}

function compareInstants(a: string, b: string): number {
  const difference = Date.parse(a) - Date.parse(b);
  if (difference !== 0 && !Number.isNaN(difference)) return difference;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Newest first by first publish time, then trip id, so the order never depends on the database. */
export function newestFirst(a: ListingTrip, b: ListingTrip): number {
  const byTime = compareInstants(b.firstPublishedAt, a.firstPublishedAt);
  if (byTime !== 0) return byTime;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** AC-6: price either way with newest, then id, breaking ties. No ranking exists (rule 2). */
export function sortTrips(trips: readonly ListingTrip[], sort: SortKey): ListingTrip[] {
  return [...trips].sort((a, b) => {
    if (sort === "price_asc" && a.pricePiasters !== b.pricePiasters) {
      return a.pricePiasters - b.pricePiasters;
    }
    if (sort === "price_desc" && a.pricePiasters !== b.pricePiasters) {
      return b.pricePiasters - a.pricePiasters;
    }
    return newestFirst(a, b);
  });
}

export type PageOf<T> = {
  items: T[];
  total: number;
  page: number;
  lastPage: number;
  /** The requested page is past the last one: the page redirects (page 1 never is). */
  outOfRange: boolean;
};

export type ListingPage = PageOf<ListingTrip>;

/**
 * AC-1: the last page is at least 1, so an empty list is page 1 and never redirects. Shared by the
 * trip lists and the agency list (spec 0006 AC-1).
 */
export function pageOf<T>(items: readonly T[], page: number, size: number): PageOf<T> {
  const total = items.length;
  const lastPage = Math.max(1, Math.ceil(total / size));
  const outOfRange = page > lastPage;
  const from = (page - 1) * size;
  return {
    items: outOfRange ? [] : items.slice(from, from + size),
    total,
    page,
    lastPage,
    outOfRange,
  };
}

/** AC-5 hint: the lowest and highest adult price (piasters) among the trips, or null when none. */
export function priceRange(trips: readonly ListingTrip[]): { min: number; max: number } | null {
  const first = trips[0];
  if (!first) return null;
  let min = first.pricePiasters;
  let max = first.pricePiasters;
  for (const trip of trips) {
    if (trip.pricePiasters < min) min = trip.pricePiasters;
    if (trip.pricePiasters > max) max = trip.pricePiasters;
  }
  return { min, max };
}

/** AC-2: the card says "per adult" exactly when the trip page does, that is when a child price exists. */
export function priceUnit(trip: Pick<ListingTrip, "childPricePiasters">): "perPerson" | "perAdult" {
  return trip.childPricePiasters === null ? "perPerson" : "perAdult";
}
