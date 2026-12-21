import { platform } from "@/config/platform";
import { type DisplayCurrency, isDisplayCurrency } from "@/lib/fx/convert";
import { foldSearchText } from "./search-text";

// Listing state from the URL (spec 0005 AC-4, AC-5, AC-7). Every value is normalized here, and a
// value counts only when it is valid and not its default: a GET form sent without JavaScript (which
// sends every field, empty ones included) gives the same state as a tidy link. Invalid values are
// dropped silently, never an error page.

export const DURATION_BUCKETS = ["under4", "half", "full", "multi"] as const;
export type DurationBucket = (typeof DURATION_BUCKETS)[number];

export const SORT_KEYS = ["newest", "price_asc", "price_desc"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

/** Typed price bounds are whole units from 0 to this (AC-5). */
export const PRICE_BOUND_MAX = 1_000_000;
/** A page number above this counts as past the end (AC-1). */
export const PAGE_MAX = 10_000;

export type SearchParams = Record<string, string | string[] | undefined>;

export type ListingState = {
  /**
   * Spec 0013 round 4, AC-22: the destination chip on `/trips` (a slug in its valid shape). The page
   * drops one that names no destination with visible trips; pages scoped another way set it to null.
   */
  dest: string | null;
  /**
   * The agency list's "Verified providers only" filter (owner 2026-12-05). Only the agency list sets
   * it; trip listings leave it out, so their links never carry `verified`.
   */
  verified?: boolean;
  /** The normalized search text ("" when there is none). */
  q: string;
  /** Folded search words (`foldSearchText`), at most `platform.searchMaxWords`. */
  words: string[];
  /** Whole units of the price currency (`cur`, else EGP), inclusive. */
  min: number | null;
  max: number | null;
  /**
   * 06b (AC-24): the currency `min` and `max` are typed in; null means EGP. Kept only with a bound,
   * so `cur` alone (or `cur=EGP`) never reaches a link.
   */
  cur: DisplayCurrency | null;
  /** Ticked duration buckets in their fixed order, no repeats. */
  dur: DurationBucket[];
  sort: SortKey;
  page: number;
};

/** The parts of the state a link carries. */
export type ListingLink = Pick<
  ListingState,
  "dest" | "verified" | "q" | "min" | "max" | "cur" | "dur" | "sort" | "page"
>;

export const DEFAULT_LINK: ListingLink = {
  dest: null,
  q: "",
  min: null,
  max: null,
  cur: null,
  dur: [],
  sort: "newest",
  page: 1,
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function all(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Trims, collapses whitespace, and cuts to the length limit without splitting a character. */
export function normalizeQuery(raw: string | undefined): string {
  if (!raw) return "";
  const collapsed = raw.replace(/\s+/g, " ").trim();
  return Array.from(collapsed).slice(0, platform.searchMaxLength).join("").trim();
}

/** The search words, folded for matching (`foldSearchText`: case, accents, Arabic letter forms). */
export function searchWords(q: string): string[] {
  if (q === "") return [];
  return foldSearchText(q).split(" ").filter(Boolean).slice(0, platform.searchMaxWords);
}

const ARABIC_INDIC_DIGIT = /[٠-٩]/g;
const EXTENDED_ARABIC_INDIC_DIGIT = /[۰-۹]/g;
// Spaces (any width), commas, and the Arabic thousands separator and comma.
const NUMBER_NOISE = /[\s,٬،]/g;

/** A typed price bound: Arabic Indic digits, spaces, and commas are fine; anything else drops it. */
export function parsePriceBound(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const cleaned = raw
    .replace(ARABIC_INDIC_DIGIT, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(EXTENDED_ARABIC_INDIC_DIGIT, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(NUMBER_NOISE, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isSafeInteger(value) && value <= PRICE_BOUND_MAX ? value : null;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A destination slug in its valid shape (lowercase words and hyphens, at most 80), else null. */
export function parseDestination(raw: string | string[] | undefined): string | null {
  const value = first(raw)?.trim().toLowerCase();
  return value && value.length <= 80 && SLUG.test(value) ? value : null;
}

/** Repeated `dur` keys and comma lists both work; unknown tokens are dropped. */
export function parseDurations(raw: string | string[] | undefined): DurationBucket[] {
  const tokens = new Set(
    all(raw)
      .flatMap((value) => value.split(","))
      .map((token) => token.trim()),
  );
  return DURATION_BUCKETS.filter((bucket) => tokens.has(bucket));
}

export function parseSort(raw: string | string[] | undefined): SortKey {
  const value = first(raw);
  return (SORT_KEYS as readonly string[]).includes(value ?? "") ? (value as SortKey) : "newest";
}

/** A whole number above 0, else 1; anything above `PAGE_MAX` counts as past the end. */
export function parseListingPage(raw: string | string[] | undefined): number {
  const text = first(raw);
  // Digits only: `Number()` would also take "1e3", "0x10", " 5 ", and "+5" as pages.
  if (text === undefined || !/^\d+$/.test(text)) return 1;
  const page = Number(text);
  if (page < 1) return 1;
  return Math.min(page, PAGE_MAX + 1);
}

// The parameters a language switch carries (AC-19). An allowlist, never a deny list: a token, a
// signed value, or anything else in the address stays behind (rule 9). `cur` is the 06b currency.
const SWITCH_PARAMS = new Set(["dest", "q", "min", "max", "cur", "dur", "sort", "page"]);
/** On the comparison page only its trip list and the currency travel (spec 0008 AC-8). */
const COMPARE_SWITCH_PARAMS = new Set(["trips", "cur"]);

/**
 * The parameters of a query string the other language's link keeps, repeated keys kept: the
 * listing's on every page, the trip list on `/compare` only (path without the locale prefix).
 */
export function languageSwitchQuery(
  search: string,
  pathname = "",
): Record<string, string | string[]> {
  const allowed = pathname === "/compare" ? COMPARE_SWITCH_PARAMS : SWITCH_PARAMS;
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(search)) {
    if (!allowed.has(key)) continue;
    const existing = query[key];
    if (existing === undefined) query[key] = value;
    else query[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return query;
}

export function parseListingParams(params: SearchParams): ListingState {
  const q = normalizeQuery(first(params.q));
  let min = parsePriceBound(first(params.min));
  let max = parsePriceBound(first(params.max));
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  const rawCur = first(params.cur);
  const cur = (min !== null || max !== null) && isDisplayCurrency(rawCur) ? rawCur : null;
  return {
    dest: parseDestination(params.dest),
    q,
    words: searchWords(q),
    min,
    max,
    cur,
    dur: parseDurations(params.dur),
    sort: parseSort(params.sort),
    page: parseListingPage(params.page),
  };
}

/**
 * A list already scoped to one destination or agency: the `/trips` destination chip does not apply,
 * and its links never carry one (spec 0013 AC-22).
 */
export function scopedListingParams(params: SearchParams): ListingState {
  return { ...parseListingParams(params), dest: null };
}

/**
 * A destination chip, price, duration, or non default sort is set (AC-7, AC-16; the chip from spec
 * 0013 AC-22). The search text is separate.
 */
export function hasFilters(state: ListingLink): boolean {
  return (
    state.dest !== null ||
    state.min !== null ||
    state.max !== null ||
    state.dur.length > 0 ||
    state.sort !== "newest"
  );
}

/** Search text or any filter: such pages are `noindex` (AC-15). */
export function isFaceted(state: ListingLink): boolean {
  return state.q !== "" || hasFilters(state);
}

/** The query string for a listing state: defaults left out, durations as repeated keys. */
export function listingQuery(link: ListingLink): string {
  const params = new URLSearchParams();
  if (link.dest) params.set("dest", link.dest);
  if (link.verified) params.set("verified", "1");
  if (link.q) params.set("q", link.q);
  if (link.min !== null) params.set("min", String(link.min));
  if (link.max !== null) params.set("max", String(link.max));
  if (link.cur !== null && (link.min !== null || link.max !== null)) params.set("cur", link.cur);
  for (const bucket of link.dur) params.append("dur", bucket);
  if (link.sort !== "newest") params.set("sort", link.sort);
  if (link.page > 1) params.set("page", String(link.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** The state as a link with some parts changed; any change other than the page resets it to 1. */
export function withChanges(state: ListingLink, changes: Partial<ListingLink>): ListingLink {
  const next = { ...state, ...changes };
  if (!("page" in changes)) next.page = 1;
  return next;
}
