import "server-only";
import { publicTripDepartures } from "@/lib/departures/queries";
import { raiseAlert } from "@/lib/observability/alerts";
import { createPublicClient } from "@/lib/supabase/public";
import type { CompareDates, CompareTrip } from "./rows";

// Comparison reads (spec 0008 AC-4, AC-5): one anonymous trips query (RLS shows only published trips
// of active agencies) and the existing `api.trip_departures` per trip. Nothing new in the database.

const COMPARE_COLUMNS = `
  id, slug, title, title_ar, price_per_person_piasters, child_price_per_person_piasters, child_max_age,
  duration_hours, duration_days, duration_nights,
  incl_transport, incl_guide, incl_meals, incl_accommodation, incl_equipment, incl_entry_tickets,
  included_other, itinerary, extra_costs, pickup_area,
  departure_location, transport_to_destination, transport_at_destination, audience, min_age, page,
  agency:agencies!inner(slug, name, name_ar),
  destination:destinations!inner(slug, name, name_ar),
  media:trip_media(id, kind, storage_path, position, caption, created_at, slot)
`;

/**
 * The visible trips among these slugs, in the slugs' order, and the valid slugs nobody can see
 * (unknown, unpublished, or of a disabled agency). A database error throws (500 page, Sentry).
 */
export async function loadComparedTrips(
  slugs: readonly string[],
): Promise<{ trips: CompareTrip[]; dropped: string[] }> {
  if (slugs.length === 0) return { trips: [], dropped: [] };
  const { data, error } = await createPublicClient()
    .from("trips")
    .select(COMPARE_COLUMNS)
    .in("slug", [...slugs]);
  if (error) throw new Error(`loadComparedTrips failed (${error.code ?? "unknown"}).`);
  const bySlug = new Map(
    (data as unknown as CompareTrip[]).map((row) => [
      row.slug,
      { ...row, duration_hours: row.duration_hours === null ? null : Number(row.duration_hours) },
    ]),
  );
  return {
    trips: slugs.flatMap((slug) => bySlug.get(slug) ?? []),
    dropped: slugs.filter((slug) => !bySlug.has(slug)),
  };
}

/** Each trip's dates, in order; a failed call becomes `failed` for that trip and raises an alert. */
export async function loadCompareDates(trips: readonly CompareTrip[]): Promise<CompareDates[]> {
  const results = await Promise.allSettled(trips.map((trip) => publicTripDepartures(trip.id)));
  return results.map((result, index) => {
    if (result.status === "fulfilled") return { failed: false, rows: result.value };
    raiseAlert("Compare: a trip's dates could not be read", {
      tripId: trips[index]?.id,
      reason: result.reason instanceof Error ? result.reason.message : "unknown",
    });
    return { failed: true };
  });
}
