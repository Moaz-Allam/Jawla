import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { DbErrorDetail } from "@/lib/db/errors";
import type { Database } from "@/lib/supabase/database.types";
import type { TripStatus } from "../queries";
import { type Answers, answersSchema, readAnswers } from "./answers";
import type { PhotoBox, RejectReason, TripOptions } from "./lists";
import type { FormMedia } from "./photos";
import { upgradeAnswers } from "./upgrade";

// Reads for the standard trip form (spec 0031), all with the caller's own session: an agency sees only
// its own trips and drafts, and every staff member reads the lists.

type Client = SupabaseClient<Database>;

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

const placeDetails = z.object({
  line: z.string(),
  line_ar: z.string(),
  see: z.string(),
  see_ar: z.string(),
  do: z.array(z.string()),
});
const activityDetails = z.object({
  verb: z.string(),
  noun: z.string(),
  noun_ar: z.string(),
  headline: z.string().optional(),
  headline_ar: z.string().optional(),
  gear: z.string().optional(),
  gear_ar: z.string().optional(),
  free: z.boolean().optional(),
  bring: z.array(z.string()).optional(),
});
const pointDetails = z.object({ map_url: z.string() });

export type LoadedOptions = { options: TripOptions; destinationIds: Map<string, string> };

/**
 * Every list the form and the writer use. Switched off items come too, marked `off`: a trip that
 * already uses one keeps its page, and the form offers it to nobody else.
 */
export async function loadTripOptions(supabase: Client): Promise<LoadedOptions> {
  const [destinations, rows] = await Promise.all([
    supabase.from("destinations").select("id, slug, name, name_ar").order("name"),
    supabase
      .from("trip_options")
      .select("kind, code, destination_id, city, label, label_ar, details, is_active")
      .order("label"),
  ]);
  if (destinations.error) failed("loadTripOptions destinations", destinations.error);
  if (rows.error) failed("loadTripOptions", rows.error);

  const slugs = new Map(destinations.data.map((row) => [row.id, row.slug]));
  const options: TripOptions = {
    destinations: destinations.data.map((row) => ({
      slug: row.slug,
      name: row.name,
      nameAr: row.name_ar,
    })),
    places: [],
    activities: [],
    meetingPoints: [],
  };
  for (const row of rows.data) {
    const shared = {
      code: row.code,
      label: row.label,
      labelAr: row.label_ar,
      ...(row.is_active ? {} : { off: true }),
    };
    if (row.kind === "place") {
      const text = placeDetails.parse(row.details);
      options.places.push({
        ...shared,
        destination: slugs.get(row.destination_id ?? "") ?? "",
        line: text.line,
        lineAr: text.line_ar,
        see: text.see,
        seeAr: text.see_ar,
        do: text.do,
      });
    } else if (row.kind === "activity") {
      const text = activityDetails.parse(row.details);
      options.activities.push({
        ...shared,
        verb: text.verb,
        noun: text.noun,
        nounAr: text.noun_ar,
        headline: text.headline,
        headlineAr: text.headline_ar,
        gear: text.gear,
        gearAr: text.gear_ar,
        free: text.free,
        bring: text.bring ?? [],
      });
    } else {
      options.meetingPoints.push({
        ...shared,
        city: row.city ?? "",
        mapUrl: pointDetails.parse(row.details).map_url,
      });
    }
  }
  return {
    options,
    destinationIds: new Map(destinations.data.map((row) => [row.slug, row.id])),
  };
}

export type TripForm = {
  id: string;
  slug: string;
  title: string;
  status: TripStatus;
  agencyId: string;
  /** False for a trip made before the form, until it is published from here. */
  standard: boolean;
  hiddenByAdmin: boolean;
  /** The answers behind the live page. */
  live: Answers | null;
  /** The answers being written; the live ones until something changes. */
  answers: Answers;
  /** When the draft was saved last, so two windows never overwrite each other. Null: no draft yet. */
  version: string | null;
  submittedAt: string | null;
  submittedBy: string | null;
  /** Why the trip could not go live after its photos passed; null when nothing stopped it. */
  heldBack: HeldBack | null;
  media: FormMedia[];
};

export type HeldBack = { code: string; detail?: DbErrorDetail };

const heldBackSchema = z.object({
  code: z.string(),
  detail: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export async function loadTripForm(supabase: Client, tripId: string): Promise<TripForm | null> {
  const { data, error } = await supabase
    .from("trips")
    .select(
      `id, slug, title, status, agency_id, standard, hidden_by_admin, answers, audience, min_age,
      price_per_person_piasters, child_price_per_person_piasters, child_max_age, duration_nights, duration_hours,
      destination:destinations!inner(slug),
      draft:trip_drafts(answers, updated_at, submitted_at, submitted_by, held_back),
      media:trip_media(id, kind, slot, review, reject_reason, storage_path, poster_path, width, height, position, created_at,
        approved_for, on_page)`,
    )
    .eq("id", tripId)
    .neq("status", "private")
    .maybeSingle();
  if (error) failed("loadTripForm", error);
  if (!data) return null;

  // Spec 0035: a public trip's older answers open in today's questions (this form never loads an offer).
  const live = data.answers === null ? null : upgradeAnswers(readAnswers(data.answers));
  const media = [...data.media]
    .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    .map((row): FormMedia => ({
      id: row.id,
      kind: row.kind === "video" ? "video" : "photo",
      slot: row.slot as PhotoBox | null,
      review: row.review as FormMedia["review"],
      rejectReason: row.reject_reason as RejectReason | null,
      path: row.storage_path,
      posterPath: row.poster_path,
      width: row.width,
      height: row.height,
      approvedFor: row.approved_for,
      onPage: row.on_page,
    }));
  return {
    id: data.id,
    slug: data.slug,
    title: data.title,
    status: data.status as TripStatus,
    agencyId: data.agency_id,
    standard: data.standard,
    hiddenByAdmin: data.hidden_by_admin,
    live,
    answers: data.draft
      ? upgradeAnswers(readAnswers(data.draft.answers))
      : (live ?? (data.standard ? { destination: data.destination.slug } : knownFrom(data))),
    version: data.draft?.updated_at ?? null,
    submittedAt: data.draft?.submitted_at ?? null,
    submittedBy: data.draft?.submitted_by ?? null,
    heldBack: heldBackSchema.safeParse(data.draft?.held_back).data ?? null,
    media,
  };
}

/** What an old trip already says exactly, so its agency does not answer it again. */
function knownFrom(trip: {
  destination: { slug: string };
  audience: string[];
  min_age: number | null;
  price_per_person_piasters: number | null;
  child_price_per_person_piasters: number | null;
  child_max_age: number | null;
  duration_nights: number | null;
  duration_hours: number | null;
}): Answers {
  const egp = (piasters: number | null) =>
    piasters !== null && piasters % 100 === 0 ? piasters / 100 : undefined;
  const known: Record<string, unknown> = {
    destination: trip.destination.slug,
    length: trip.duration_hours !== null ? "day" : trip.duration_nights ? "overnight" : undefined,
    nights: trip.duration_nights || undefined,
    audience: trip.audience.length > 0 ? trip.audience : undefined,
    minAge: trip.min_age ?? undefined,
    price: egp(trip.price_per_person_piasters),
    children: trip.child_max_age === null ? undefined : "less",
    childPrice: egp(trip.child_price_per_person_piasters),
    childMaxAge: trip.child_max_age ?? undefined,
  };
  return answersSchema.parse(
    readAnswers(
      Object.fromEntries(Object.entries(known).filter(([, value]) => value !== undefined)),
    ),
  );
}
