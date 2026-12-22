import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/observability/logger";
import type { Database } from "@/lib/supabase/database.types";
import { pingIndexNow, shouldPing } from "./indexnow";

// SEO and GEO plan §10 (owner 2026-12-22): IndexNow hears about every change a public page shows,
// not only a trip's own edit: a date or its price, a photo or video, an agency's profile, logo, or
// media. Called after the write committed, with the caller's own session (RLS lets an editor read
// what it just changed). Production only (`shouldPing`), so nothing is read elsewhere. A visible
// page only: a draft trip, or a disabled agency, is not announced. Never throws.

type Client = SupabaseClient<Database>;

type TripRef = { tripId: string } | { departureId: string };

async function tripIdOf(supabase: Client, ref: TripRef): Promise<string | null> {
  if ("tripId" in ref) return ref.tripId;
  const { data, error } = await supabase
    .from("departures")
    .select("trip_id")
    .eq("id", ref.departureId)
    .maybeSingle();
  if (error) throw new Error(`departure read failed (${error.code ?? "unknown"}).`);
  return data?.trip_id ?? null;
}

/** A published trip's page, its destination page, and its agency page, in both languages. */
export async function pingTripPagesById(supabase: Client, ref: TripRef): Promise<void> {
  if (!shouldPing()) return;
  try {
    const tripId = await tripIdOf(supabase, ref);
    if (!tripId) return;
    const { data, error } = await supabase
      .from("trips")
      .select("slug, status, destination:destinations(slug), agency:agencies(slug, disabled_at)")
      .eq("id", tripId)
      .maybeSingle();
    if (error) throw new Error(`trip read failed (${error.code ?? "unknown"}).`);
    if (!data || data.status !== "published" || !data.agency || data.agency.disabled_at) return;
    pingIndexNow([
      `/trips/${data.slug}`,
      ...(data.destination ? [`/destinations/${data.destination.slug}`] : []),
      `/agencies/${data.agency.slug}`,
    ]);
  } catch (error) {
    logger.warn("IndexNow ping skipped", {
      reason: error instanceof Error ? error.name : "unknown",
    });
  }
}

/** An active agency's page, in both languages. */
export async function pingAgencyPageById(supabase: Client, agencyId: string): Promise<void> {
  if (!shouldPing()) return;
  try {
    const { data, error } = await supabase
      .from("agencies")
      .select("slug, disabled_at")
      .eq("id", agencyId)
      .maybeSingle();
    if (error) throw new Error(`agency read failed (${error.code ?? "unknown"}).`);
    if (!data || data.disabled_at) return;
    pingIndexNow([`/agencies/${data.slug}`]);
  } catch (error) {
    logger.warn("IndexNow ping skipped", {
      reason: error instanceof Error ? error.name : "unknown",
    });
  }
}
