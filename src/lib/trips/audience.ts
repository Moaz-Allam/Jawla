// Who a trip suits and the youngest age allowed (owner 2026-12-21; migration
// trip_transport_and_audience). The database checks the same values.

export const AUDIENCE_VALUES = ["adults", "families", "solo", "couples", "groups"] as const;
export type Audience = (typeof AUDIENCE_VALUES)[number];

export const MIN_AGE_LOWEST = 1;
export const MIN_AGE_HIGHEST = 99;
/** From this minimum age the trip is for adults only. */
export const ADULT_AGE = 18;

export function isAudience(value: string): value is Audience {
  return (AUDIENCE_VALUES as readonly string[]).includes(value);
}

/** The stored audience in the fixed order, unknown values dropped (the database allows none). */
export function audienceList(values: readonly string[]): Audience[] {
  return AUDIENCE_VALUES.filter((value) => values.includes(value));
}

/**
 * Whether the booking form offers children. Not when the minimum age leaves no child age: above the
 * trip's oldest child age, or 18 and over when the trip prices no children apart.
 */
export function childrenAllowed(minAge: number | null, childMaxAge: number | null): boolean {
  if (minAge === null) return true;
  return childMaxAge === null ? minAge < ADULT_AGE : minAge <= childMaxAge;
}

// The meeting point's map link: Google Maps addresses only, as the database check
// `trips_meeting_point_map_url_format` (a place link can never point to another site).
const MAP_URL =
  /^https:\/\/((www\.)?google\.com(\.eg)?\/maps|maps\.google\.com(\.eg)?|maps\.app\.goo\.gl|goo\.gl\/maps)([/?#][A-Za-z0-9._~:/?#@!$&'()*+,;=%-]*)?$/;
export const MAP_URL_MAX = 500;

export function isMapUrl(value: string): boolean {
  return value.length <= MAP_URL_MAX && MAP_URL.test(value);
}
