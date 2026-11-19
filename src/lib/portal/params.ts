import { parseListingPage, type SearchParams } from "@/lib/discovery/params";

// Portal URL state (spec 0007 AC-5, AC-8): every value normalized here; invalid or unknown values are
// dropped silently (never an error page). Which agency it is never comes from the URL.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The booking reference alphabet of spec 0004 (no I, L, O, or U), 6 characters after `BK-`. */
const REFERENCE = /^BK-[0-9A-HJKMNP-TV-Z]{6}$/;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** A lowercase uuid, or null. */
export function parseUuid(raw: string | string[] | undefined): string | null {
  const value = first(raw)?.trim();
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

export type ReferenceSearch =
  | { kind: "none" }
  /** A reference shape: searched exactly. */
  | { kind: "exact"; reference: string }
  /** Typed but not a reference: a search that matches nothing (AC-8). */
  | { kind: "invalid"; typed: string };

/**
 * AC-8: trim, uppercase, add `BK-` when missing; letters the alphabet leaves out (I, L, O, U) are not
 * mapped to look-alikes, so such a reference simply matches nothing.
 */
export function normalizeReference(raw: string | string[] | undefined): ReferenceSearch {
  const typed = (first(raw) ?? "").trim();
  if (typed === "") return { kind: "none" };
  const upper = typed.toUpperCase().replace(/\s+/g, "");
  const reference = upper.startsWith("BK-") ? upper : `BK-${upper}`;
  return REFERENCE.test(reference) ? { kind: "exact", reference } : { kind: "invalid", typed };
}

export type TripPageState = { view: "upcoming" | "past"; page: number };

/** AC-5: `?view=past` lists cancelled and departed dates; anything else is the upcoming list. */
export function parseTripPageParams(params: SearchParams): TripPageState {
  return {
    view: first(params.view) === "past" ? "past" : "upcoming",
    page: parseListingPage(params.page),
  };
}

export function tripPageQuery(state: TripPageState): string {
  const query = new URLSearchParams();
  if (state.view === "past") query.set("view", "past");
  if (state.page > 1) query.set("page", String(state.page));
  const text = query.toString();
  return text ? `?${text}` : "";
}

export type BookingFilters = {
  when: "upcoming" | "past";
  /** A trip id; kept only when it is one of the agency's trips (checked by the page). */
  trip: string | null;
  /** A departure id; kept only when the agency can see it (checked by the page). */
  departure: string | null;
  ref: ReferenceSearch;
  page: number;
};

/** AC-8: `when`, `trip`, `departure`, `ref`, `page`; a departure makes `when` and `trip` count for nothing. */
export function parseBookingParams(params: SearchParams): BookingFilters {
  const departure = parseUuid(params.departure);
  return {
    when: first(params.when) === "past" ? "past" : "upcoming",
    trip: departure ? null : parseUuid(params.trip),
    departure,
    ref: normalizeReference(params.ref),
    page: parseListingPage(params.page),
  };
}

/** True when any filter beyond the default upcoming list is set (for "No bookings match"). */
export function hasBookingFilters(filters: BookingFilters): boolean {
  return (
    filters.when === "past" ||
    filters.trip !== null ||
    filters.departure !== null ||
    filters.ref.kind !== "none"
  );
}

/** The query string for a set of filters; defaults left out, the typed reference kept as typed. */
export function bookingsQuery(filters: BookingFilters): string {
  const query = new URLSearchParams();
  if (filters.departure) {
    query.set("departure", filters.departure);
  } else {
    if (filters.when === "past") query.set("when", "past");
    if (filters.trip) query.set("trip", filters.trip);
  }
  if (filters.ref.kind === "exact") query.set("ref", filters.ref.reference);
  if (filters.ref.kind === "invalid") query.set("ref", filters.ref.typed);
  if (filters.page > 1) query.set("page", String(filters.page));
  const text = query.toString();
  return text ? `?${text}` : "";
}
