import type { StandardPage } from "./compose";

/** A standard trip's page as `trips.page` stores it (spec 0031), written only by `api.apply_trip_form`. */
export type StoredPage = { en: StandardPage; ar: StandardPage };

/** The stored page read as plain JSON (a booking's trip); null for a trip from before the form. */
export function storedPage(value: unknown): StoredPage | null {
  return value && typeof value === "object" && "en" in value && "ar" in value
    ? (value as StoredPage)
    : null;
}

/**
 * Spec 0035: where a booking's travelers meet: their own city's point on a trip that leaves from
 * several cities, else the page's meeting line.
 */
export function meetingFor(
  page: Pick<StandardPage, "meeting" | "meetingIn"> | null | undefined,
  city: string | null,
): string | null {
  if (!page) return null;
  return (
    (city ? page.meetingIn?.find((item) => item.city === city)?.text : undefined) ?? page.meeting
  );
}
