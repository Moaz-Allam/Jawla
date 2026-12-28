import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { PhotoBox } from "./lists";

// What waits on an admin (spec 0031): photos to look at, items to add. Read with the admin's session.

type Client = SupabaseClient<Database>;

/** Files shown at once: a full page of photos to look at, the rest after these are answered. */
const QUEUE_SIZE = 60;

export type WaitingPhoto = {
  id: string;
  kind: "photo" | "video";
  slot: PhotoBox | null;
  path: string;
  posterPath: string | null;
  width: number;
  height: number;
};
export type WaitingTrip = {
  id: string;
  title: string;
  agencyName: string;
  /** The agency pressed Publish; the trip goes live when its photos pass. */
  submitted: boolean;
  photos: WaitingPhoto[];
};

export async function photosToCheck(
  supabase: Client,
): Promise<{ trips: WaitingTrip[]; total: number }> {
  const { data, count, error } = await supabase
    .from("trip_media")
    .select(
      `id, kind, slot, storage_path, poster_path, width, height,
      trip:trips!inner(id, title, agency:agencies!inner(name), draft:trip_drafts(submitted_at))`,
      { count: "exact" },
    )
    .eq("review", "pending")
    .order("created_at")
    .order("id")
    .limit(QUEUE_SIZE);
  if (error) throw new Error(`photosToCheck failed (${error.code ?? "unknown"}).`);

  const trips = new Map<string, WaitingTrip>();
  for (const row of data) {
    const trip = trips.get(row.trip.id) ?? {
      id: row.trip.id,
      title: row.trip.title,
      agencyName: row.trip.agency.name,
      submitted: row.trip.draft?.submitted_at != null,
      photos: [],
    };
    trip.photos.push({
      id: row.id,
      kind: row.kind === "video" ? "video" : "photo",
      slot: row.slot as PhotoBox | null,
      path: row.storage_path,
      posterPath: row.poster_path,
      width: row.width,
      height: row.height,
    });
    trips.set(trip.id, trip);
  }
  // A trip that waits only for this comes first; otherwise the oldest photo decides.
  return {
    trips: [...trips.values()].sort((a, b) => Number(b.submitted) - Number(a.submitted)),
    total: count ?? data.length,
  };
}

export type OptionRequest = {
  id: string;
  kind: "place" | "activity" | "meeting_point";
  name: string;
  agencyName: string;
  trip: { id: string; title: string } | null;
  createdAt: string;
};

export async function openOptionRequests(supabase: Client): Promise<OptionRequest[]> {
  const { data, error } = await supabase
    .from("trip_option_requests")
    .select("id, kind, name, created_at, agency:agencies!inner(name), trip:trips(id, title)")
    .eq("status", "open")
    .order("created_at")
    .limit(100);
  if (error) throw new Error(`openOptionRequests failed (${error.code ?? "unknown"}).`);
  return data.map((row) => ({
    id: row.id,
    kind: row.kind as OptionRequest["kind"],
    name: row.name,
    agencyName: row.agency.name,
    trip: row.trip,
    createdAt: row.created_at,
  }));
}

export type OptionItem = {
  id: string;
  kind: OptionRequest["kind"];
  code: string;
  label: string;
  labelAr: string;
  destinationId: string | null;
  city: string | null;
  details: Record<string, Json | undefined>;
  active: boolean;
};

export async function optionItems(
  supabase: Client,
  kind: OptionRequest["kind"],
): Promise<OptionItem[]> {
  const { data, error } = await supabase
    .from("trip_options")
    .select("id, kind, code, label, label_ar, destination_id, city, details, is_active")
    .eq("kind", kind)
    .order("label");
  if (error) throw new Error(`optionItems failed (${error.code ?? "unknown"}).`);
  return data.map((row) => ({
    id: row.id,
    kind: row.kind as OptionItem["kind"],
    code: row.code,
    label: row.label,
    labelAr: row.label_ar,
    destinationId: row.destination_id,
    city: row.city,
    details: row.details as OptionItem["details"],
    active: row.is_active,
  }));
}

export type TripFlag = "waiting" | "sentBack";

/** What the agency should know about its trips at a glance: photos waiting, or one that came back. */
export async function loadTripFlags(supabase: Client): Promise<Map<string, TripFlag>> {
  const [waiting, back] = await Promise.all([
    supabase.from("trip_drafts").select("trip_id").not("submitted_at", "is", null),
    supabase.from("trip_media").select("trip_id").eq("review", "rejected"),
  ]);
  if (waiting.error) throw new Error(`loadTripFlags failed (${waiting.error.code ?? "unknown"}).`);
  if (back.error) throw new Error(`loadTripFlags media failed (${back.error.code ?? "unknown"}).`);
  return new Map<string, TripFlag>([
    ...waiting.data.map((row) => [row.trip_id, "waiting"] as const),
    ...back.data.map((row) => [row.trip_id, "sentBack"] as const),
  ]);
}
