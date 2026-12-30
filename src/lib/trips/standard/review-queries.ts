import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { readAnswers } from "./answers";
import type { PhotoBox } from "./lists";
import { photoSubject } from "./photos";

// What waits on an admin (spec 0031): photos to look at, items to add. Read with the admin's session.

type Client = SupabaseClient<Database>;

/** Files shown at once: a full page of photos to look at, the rest after these are answered. */
const QUEUE_SIZE = 60;
/** Files read for one page: more than it shows, because a box the plan lost asks for no answer. */
const QUEUE_READ = 300;

export type WaitingPhoto = {
  id: string;
  kind: "photo" | "video";
  slot: PhotoBox | null;
  path: string;
  posterPath: string | null;
  width: number;
  height: number;
  /** What it should show on the plan as it is now (`photoSubject`): it is approved for exactly that. */
  subject: string[];
};
export type WaitingTrip = {
  id: string;
  title: string;
  agencyName: string;
  /** The agency pressed Publish; the trip goes live when its photos pass. */
  submitted: boolean;
  photos: WaitingPhoto[];
};

const WAITING = (draft: "draft:trip_drafts" | "draft:trip_drafts!inner") =>
  `id, kind, slot, storage_path, poster_path, width, height,
  trip:trips!inner(id, title, answers, agency:agencies!inner(name), destination:destinations!inner(slug),
    ${draft}(submitted_at, answers))` as const;

export async function photosToCheck(
  supabase: Client,
): Promise<{ trips: WaitingTrip[]; total: number }> {
  // Trips that wait only for this come first, however many older photos there are; then the oldest.
  const [sent, all] = await Promise.all([
    supabase
      .from("trip_media")
      .select(WAITING("draft:trip_drafts!inner"))
      .eq("review", "pending")
      .not("trip.draft.submitted_at", "is", null)
      .order("created_at")
      .order("id")
      .limit(QUEUE_READ),
    supabase
      .from("trip_media")
      .select(WAITING("draft:trip_drafts"), { count: "exact" })
      .eq("review", "pending")
      .order("created_at")
      .order("id")
      .limit(QUEUE_READ),
  ]);
  if (sent.error) throw new Error(`photosToCheck failed (${sent.error.code ?? "unknown"}).`);
  if (all.error) throw new Error(`photosToCheck failed (${all.error.code ?? "unknown"}).`);

  const first = new Set(sent.data.map((row) => row.id));
  const rows = [...sent.data, ...all.data.filter((row) => !first.has(row.id))].map((row) => ({
    ...row,
    subject: photoSubject(
      {
        destination: row.trip.destination.slug,
        ...readAnswers(row.trip.draft?.answers ?? row.trip.answers ?? {}),
      },
      row.slot as PhotoBox | null,
    ),
  }));
  const asked = rows.filter((row) => row.subject.length > 0);

  const trips = new Map<string, WaitingTrip>();
  for (const row of asked.slice(0, QUEUE_SIZE)) {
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
      subject: row.subject,
    });
    trips.set(trip.id, trip);
  }
  return {
    trips: [...trips.values()],
    total: Math.max((all.count ?? 0) - (rows.length - asked.length), asked.length),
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

export type TripFlag = "waiting" | "sentBack" | "heldBack";

/**
 * What the agency should know about its trips at a glance: photos waiting, one that came back, or a
 * trip that could not go live after its photos passed (the form says why).
 */
export async function loadTripFlags(supabase: Client): Promise<Map<string, TripFlag>> {
  const [drafts, back] = await Promise.all([
    supabase
      .from("trip_drafts")
      .select("trip_id, held_back")
      .or("submitted_at.not.is.null,held_back.not.is.null"),
    supabase.from("trip_media").select("trip_id").eq("review", "rejected"),
  ]);
  if (drafts.error) throw new Error(`loadTripFlags failed (${drafts.error.code ?? "unknown"}).`);
  if (back.error) throw new Error(`loadTripFlags media failed (${back.error.code ?? "unknown"}).`);
  const flag = (rows: { trip_id: string }[], value: TripFlag) =>
    rows.map((row) => [row.trip_id, value] as const);
  return new Map<string, TripFlag>([
    ...flag(
      drafts.data.filter((row) => row.held_back === null),
      "waiting",
    ),
    ...flag(back.data, "sentBack"),
    ...flag(
      drafts.data.filter((row) => row.held_back !== null),
      "heldBack",
    ),
  ]);
}

/** Spec 0034: an activity an agency typed, waiting for an admin. */
export type TypedToCheck = {
  id: string;
  text: string;
  createdAt: string;
  trip: { id: string; title: string; agency: string };
};

/** Spec 0034: the typed activities waiting for an admin, oldest first (admins only, by RLS). */
export async function typedToCheck(supabase: Client): Promise<TypedToCheck[]> {
  const { data, error } = await supabase
    .from("trip_typed_activities")
    .select("id, text, created_at, trip:trips!inner(id, title, agency:agencies!inner(name))")
    .eq("status", "pending")
    .order("created_at")
    .limit(100);
  if (error) throw new Error(`typedToCheck failed (${error.code ?? "unknown"}).`);
  return data.map((row) => ({
    id: row.id,
    text: row.text,
    createdAt: row.created_at,
    trip: { id: row.trip.id, title: row.trip.title, agency: row.trip.agency.name },
  }));
}
