import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppLocale } from "@/i18n/routing";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import { type CustomOffer, offerFromJson } from "./queries";

/** Where an admin reads a custom trip: its booking, since it has no page of its own. Null for any other trip. */
export async function customTripBooking(
  supabase: SupabaseClient<Database>,
  tripId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("bookings")
    .select("reference, trip:trips!inner(status)")
    .eq("trip_id", tripId)
    .eq("trip.status", "private")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error)
    throw new Error(`Reading a custom trip's booking failed (${error.code ?? "unknown"}).`);
  return data?.reference ?? null;
}

/**
 * The whole trip behind a custom booking (spec 0033 AC-18): what the traveler read when they booked,
 * from the booking's own trip, which nobody can change. Null for a trip from the site. Read with the secret
 * key, so the caller first proves who may see the booking (the booking page's door, or an admin). A failed
 * read leaves it out: the booking page shows the plan and the pickup without it.
 */
export async function loadBookedTrip(
  bookingId: string,
  locale: AppLocale,
): Promise<CustomOffer | null> {
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("custom_trip_of_booking", { p_booking_id: bookingId });
  if (error) {
    logger.warn("custom_trip.read_failed", { bookingId, code: error.code ?? "unknown" });
    return null;
  }
  return offerFromJson(data, locale);
}
