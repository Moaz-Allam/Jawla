import type { StandardPage } from "./compose";

/** A standard trip's page as `trips.page` stores it (spec 0031), written only by `api.apply_trip_form`. */
export type StoredPage = { en: StandardPage; ar: StandardPage };

/** The stored page read as plain JSON (a booking's trip); null for a trip from before the form. */
export function storedPage(value: unknown): StoredPage | null {
  return value && typeof value === "object" && "en" in value && "ar" in value
    ? (value as StoredPage)
    : null;
}
