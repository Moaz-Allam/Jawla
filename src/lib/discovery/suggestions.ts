import type { AppLocale } from "@/i18n/routing";
import { agencyDisplayName, destinationsWithTrips } from "./home";
import type { ListingTrip } from "./listing";
import { type ContentLang, localized } from "./localized";
import { foldSearchText } from "./search-text";

// Search suggestions (owner 2026-12-21: typing "daha" offers the Dahab destination and its trips).
// The index is built on the server from the visible trips (the discovery read, so row level security
// decided what is in it) and served cached from `/api/search/suggestions`; the browser loads it once
// and matches as the visitor types. Pure and safe in the browser.

export type SuggestIndex = {
  destinations: { slug: string; name: string; nameAr: string | null; tripCount: number }[];
  trips: {
    slug: string;
    title: string;
    titleAr: string | null;
    destination: string;
    destinationAr: string | null;
  }[];
  agencies: { slug: string; name: string; nameAr: string | null }[];
};

export type SuggestionKind = "destination" | "trip" | "agency";

export type Suggestion = {
  kind: SuggestionKind;
  /** Locale free path for `Link` (`/destinations/dahab`). */
  href: string;
  label: string;
  lang: ContentLang;
  /** The destination of a trip, or the trip count of a destination (as a number). */
  detail: { text: string; lang: ContentLang } | { count: number } | null;
};

/** At most this many suggestions of each kind, and in all. */
export const SUGGESTION_LIMITS = { destination: 3, trip: 5, agency: 2, total: 8 } as const;

export function buildSuggestIndex(trips: readonly ListingTrip[]): SuggestIndex {
  const agencies = new Map<string, SuggestIndex["agencies"][number]>();
  for (const trip of trips) {
    if (!agencies.has(trip.agency.id)) {
      agencies.set(trip.agency.id, {
        slug: trip.agency.slug,
        name: trip.agency.name,
        nameAr: trip.agency.nameAr,
      });
    }
  }
  return {
    destinations: destinationsWithTrips(trips).map((destination) => ({
      slug: destination.slug,
      name: destination.name,
      nameAr: destination.nameAr,
      tripCount: destination.tripCount,
    })),
    trips: trips.map((trip) => ({
      slug: trip.slug,
      title: trip.title,
      titleAr: trip.titleAr,
      destination: trip.destination.name,
      destinationAr: trip.destination.nameAr,
    })),
    agencies: [...agencies.values()],
  };
}

/**
 * How well the folded words match the folded fields: null when a word is missing from every field;
 * otherwise lower is better (a field that starts with the whole query first, then words that start a
 * word, then anywhere inside).
 */
function rank(fields: readonly (string | null)[], query: string, words: readonly string[]) {
  const folded = fields.filter((field): field is string => Boolean(field)).map(foldSearchText);
  if (!words.every((word) => folded.some((field) => field.includes(word)))) return null;
  if (folded.some((field) => field.startsWith(query))) return 0;
  const startsAWord = (field: string, word: string) =>
    field.startsWith(word) || field.includes(` ${word}`) || field.includes(`-${word}`);
  if (words.every((word) => folded.some((field) => startsAWord(field, word)))) return 1;
  return 2;
}

function best<T>(items: readonly T[], score: (item: T) => number | null, limit: number): T[] {
  return items
    .map((item, index) => ({ item, index, score: score(item) }))
    .filter((entry): entry is { item: T; index: number; score: number } => entry.score !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** Destinations, then trips, then agencies matching the typed text; none under 2 characters. */
export function suggest(index: SuggestIndex, raw: string, locale: AppLocale): Suggestion[] {
  const query = foldSearchText(raw.replace(/\s+/g, " ").trim());
  if (Array.from(query).length < 2) return [];
  const words = query.split(" ").filter(Boolean);

  const destinations = best(
    index.destinations,
    (d) => rank([d.name, d.nameAr], query, words),
    SUGGESTION_LIMITS.destination,
  ).map((d): Suggestion => {
    const name = localized(d.name, d.nameAr, locale);
    return {
      kind: "destination",
      href: `/destinations/${d.slug}`,
      label: name.text,
      lang: name.lang,
      detail: { count: d.tripCount },
    };
  });
  const trips = best(
    index.trips,
    (t) => rank([t.title, t.titleAr, t.destination, t.destinationAr], query, words),
    SUGGESTION_LIMITS.trip,
  ).map((t): Suggestion => {
    const title = localized(t.title, t.titleAr, locale);
    return {
      kind: "trip",
      href: `/trips/${t.slug}`,
      label: title.text,
      lang: title.lang,
      detail: localized(t.destination, t.destinationAr, locale),
    };
  });
  const agencies = best(
    index.agencies,
    (a) => rank([a.name, a.nameAr], query, words),
    SUGGESTION_LIMITS.agency,
  ).map((a): Suggestion => {
    const name = agencyDisplayName(a, locale);
    return {
      kind: "agency",
      href: `/agencies/${a.slug}`,
      label: name,
      lang: locale === "ar" && a.nameAr ? "ar" : "en",
      detail: null,
    };
  });
  return [...destinations, ...trips, ...agencies].slice(0, SUGGESTION_LIMITS.total);
}
