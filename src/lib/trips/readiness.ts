// What a trip still needs before it can be published (spec 0003 AC-6). Mirrors the database's
// publish check in private.guard_trips(), which stays the gate; this only names the missing items
// for the admin.

export const READINESS_ITEMS = [
  "summary",
  "description",
  "price",
  "duration",
  "pickupArea",
  "photo",
] as const;

export type ReadinessItem = (typeof READINESS_ITEMS)[number];

export type ReadinessInput = {
  summary: string | null;
  description: string | null;
  price_per_person_piasters: number | null;
  duration_hours: number | null;
  duration_days: number | null;
  pickup_area: string | null;
};

/** The missing items, in the order the editor lists them; empty when the trip can be published. */
export function publishReadiness(trip: ReadinessInput, photoCount: number): ReadinessItem[] {
  const missing: ReadinessItem[] = [];
  if (!trip.summary) missing.push("summary");
  if (!trip.description) missing.push("description");
  if (trip.price_per_person_piasters === null) missing.push("price");
  if (trip.duration_hours === null && trip.duration_days === null) missing.push("duration");
  if (!trip.pickup_area) missing.push("pickupArea");
  if (photoCount < 1) missing.push("photo");
  return missing;
}
