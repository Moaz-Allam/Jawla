import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { platform } from "@/config/platform";
import type { Database } from "@/lib/supabase/database.types";
import { createPublicClient } from "@/lib/supabase/public";

// Departure reads (spec 0004 AC-6, AC-7). Seat numbers always come from the database functions in
// the `api` schema, never from a stored count or the browser (rule 1).

type Client = SupabaseClient<Database>;

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

export type AdminDeparture = {
  id: string;
  departsAt: string;
  status: "scheduled" | "cancelled";
  allocated: number;
  confirmed: number;
  held: number;
  available: number;
  departed: boolean;
  cancelledAt: string | null;
  /** Spec 0024: the date's own prices in piasters; null follows the trip's price. */
  adultPricePiasters: number | null;
  childPricePiasters: number | null;
};

/** AC-6: every departure of a trip with its seat counts, for the admin's own session. */
export async function adminTripDepartures(
  supabase: Client,
  tripId: string,
): Promise<AdminDeparture[]> {
  const { data, error } = await supabase
    .schema("api")
    .rpc("admin_trip_departures", { p_trip_id: tripId });
  if (error) failed("adminTripDepartures", error);
  return data.map((row) => ({
    id: row.id,
    departsAt: row.departs_at,
    status: row.status === "cancelled" ? "cancelled" : "scheduled",
    allocated: row.allocated_seats,
    confirmed: row.confirmed_seats,
    held: row.held_seats,
    available: row.available_seats,
    departed: row.departed,
    cancelledAt: row.cancelled_at,
    adultPricePiasters: row.adult_price_piasters,
    childPricePiasters: row.child_price_piasters,
  }));
}

/** Spec 0024: each date carries the prices it sells at (its own, else the trip's), in piasters. */
export type PublicDeparture = {
  id: string;
  departsAt: string;
  available: number;
  adultPiasters: number;
  childPiasters: number;
};

/**
 * AC-7: what the public trip page shows, read as an anonymous visitor: scheduled departures of a
 * visible trip leaving after the sales cutoff, soonest first, with available seats only.
 */
export async function publicTripDepartures(tripId: string): Promise<PublicDeparture[]> {
  const { data, error } = await createPublicClient()
    .schema("api")
    .rpc("trip_departures", { p_trip_id: tripId, p_cutoff_hours: platform.bookingCutoffHours });
  if (error) failed("publicTripDepartures", error);
  return data.map((row) => ({
    id: row.id,
    departsAt: row.departs_at,
    available: row.available_seats,
    adultPiasters: row.adult_price_piasters,
    childPiasters: row.child_price_piasters,
  }));
}
