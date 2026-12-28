"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireAdmin, requireListingEditor } from "@/lib/auth/session";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { cairoParts } from "@/lib/departures/time";
import { removeMediaFiles } from "@/lib/media/server";
import { payoutDetailsOf } from "@/lib/payouts/queries";
import { pingTripPagesById } from "@/lib/seo/indexnow-pages";
import type { Database } from "@/lib/supabase/database.types";
import { mediaIdSchema, tripIdSchema } from "../schemas";
import { answersSchema } from "./answers";
import { REJECT_REASONS } from "./lists";
import { loadTripForm, loadTripOptions, type TripForm } from "./load";
import { photoState } from "./photos";
import { publishForm, publishIfReady, type PublishRefusal } from "./publish";
import { isComplete, withoutUnasked } from "./questions";

type DraftAnswers = NonNullable<Database["public"]["Tables"]["trip_drafts"]["Insert"]["answers"]>;

// The standard trip form's actions (spec 0031). Answers are saved with the caller's own session (RLS:
// an agency writes only its own trips' drafts); the page itself is written by the server.

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function revalidateStaff() {
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
}

const createSchema = z.strictObject({
  destination: z.string().max(60).optional(),
  copyOf: tripIdSchema.optional(),
  /** Admins pick the agency; an agency login always creates for its own. */
  agencyId: tripIdSchema.optional(),
});

/** A new draft: empty but for its destination, or with the answers of one of the agency's trips. */
export async function createStandardTrip(input: unknown): Promise<ActionResult<{ id: string }>> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { options, destinationIds } = await loadTripOptions(guard.supabase);

  let answers = answersSchema.parse({});
  let agencyId =
    guard.staff.role === "admin" ? parsed.data.agencyId : (guard.staff.agency?.id ?? undefined);
  if (parsed.data.copyOf) {
    // Row level security: an agency reads only its own trips here.
    const source = await loadTripForm(guard.supabase, parsed.data.copyOf);
    if (!source || (guard.staff.role !== "admin" && source.agencyId !== agencyId)) {
      return fail("not_found");
    }
    answers = source.answers;
    agencyId = source.agencyId;
  } else {
    answers = { destination: parsed.data.destination };
  }
  if (!agencyId) return fail("invalid_agency");
  const destination = options.destinations.find((item) => item.slug === answers.destination);
  const destinationId = destinationIds.get(answers.destination ?? "");
  if (!destination || !destinationId) return fail("invalid_destination");

  // Until the first publish the title and the web address only tell drafts apart.
  const { data, error } = await guard.supabase
    .from("trips")
    .insert({
      agency_id: agencyId,
      destination_id: destinationId,
      title: `New trip to ${destination.name}`,
      slug: `new-trip-${crypto.randomUUID().slice(0, 8)}`,
      standard: true,
    })
    .select("id")
    .single();
  if (error) {
    return error.code === "23503" ? fail("invalid_agency") : refusal(error, "createStandardTrip");
  }
  const { error: draftError } = await guard.supabase
    .from("trip_drafts")
    .insert({ trip_id: data.id, answers: answers as DraftAnswers });
  if (draftError) return refusal(draftError, "createStandardTrip draft");

  revalidateStaff();
  return ok({ id: data.id });
}

const saveSchema = z.strictObject({
  tripId: tripIdSchema,
  answers: answersSchema,
  /** The draft this window last saw; null when there was none. */
  version: z.string().max(60).nullable(),
});

/**
 * Saves the answers as they are, finished or not. Refused when another window saved in between, so
 * nobody's answers are overwritten. A changed answer takes a sent trip out of the waiting line.
 */
export async function saveTripDraft(input: unknown): Promise<ActionResult<{ version: string }>> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { tripId, answers, version } = parsed.data;

  if (version === null) {
    const { data, error } = await guard.supabase
      .from("trip_drafts")
      .insert({ trip_id: tripId, answers: answers as DraftAnswers })
      .select("updated_at")
      .single();
    if (!error) return ok({ version: data.updated_at });
    if (error.code === "23505") return fail("draft_changed");
    // 42501, 23503: not this login's trip, or the trip is gone.
    if (error.code === "42501" || error.code === "23503") return fail("not_found");
    return refusal(error, "saveTripDraft");
  }

  const { data, error } = await guard.supabase
    .from("trip_drafts")
    .update({ answers: answers as DraftAnswers })
    .eq("trip_id", tripId)
    .eq("updated_at", version)
    .select("updated_at");
  if (error) return refusal(error, "saveTripDraft");
  const saved = data[0];
  return saved ? ok({ version: saved.updated_at }) : fail("draft_changed");
}

const submitSchema = z.strictObject({ tripId: tripIdSchema, version: z.string().max(60) });

/**
 * Publish, or update the live page. With every needed photo approved it happens at once; otherwise
 * the trip waits, and goes live by itself when an admin approves the photos.
 */
export async function submitTripForm(
  input: unknown,
): Promise<ActionResult<{ outcome: "live" | "waiting" }> | PublishRefusal> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");

  const [form, loaded] = await Promise.all([
    loadTripForm(guard.supabase, parsed.data.tripId),
    loadTripOptions(guard.supabase),
  ]);
  if (!form) return fail("not_found");
  if (form.version !== parsed.data.version) return fail("draft_changed");
  if (guard.staff.role !== "admin" && form.hiddenByAdmin) return fail("trip_hidden_by_admin");

  const answers = withoutUnasked(form.answers, loaded.options);
  if (!isComplete(answers, loaded.options)) return fail("trip_form_incomplete");
  const photos = photoState(answers, form.media);
  if (!photos.complete) return fail("trip_photos_needed");

  if (photos.approved) {
    const result = await publishForm(guard.supabase, form, loaded, guard.staff.userId);
    if (!result.ok) return result;
    revalidatePublicPages();
    revalidateStaff();
    return ok({ outcome: "live" });
  }

  // What would stop it later, when the photos pass and nobody is here to read a refusal.
  const later = await stopsPublishing(guard.supabase, form, answers.groupMax ?? 0);
  if (later && guard.staff.role !== "admin") return later;

  const { error } = await guard.supabase
    .from("trip_drafts")
    .update({ submitted_at: new Date().toISOString() })
    .eq("trip_id", form.id);
  if (error) return refusal(error, "submitTripForm");
  revalidateStaff();
  return ok({ outcome: "waiting" });
}

/** The two publishing rules of the database that do not depend on the photos (it checks them again). */
async function stopsPublishing(
  supabase: SupabaseClient<Database>,
  form: TripForm,
  groupMax: number,
): Promise<PublishRefusal | null> {
  const [payout, dates] = await Promise.all([
    form.status === "published" ? true : payoutDetailsOf(supabase, form.agencyId),
    supabase
      .from("departures")
      .select("departs_at, allocated_seats")
      .eq("trip_id", form.id)
      .eq("status", "scheduled")
      .gt("departs_at", new Date().toISOString())
      .gt("allocated_seats", groupMax)
      .order("departs_at")
      .limit(1),
  ]);
  if (dates.error) throw new Error(`stopsPublishing dates failed (${dates.error.code}).`);
  if (!payout) return { ok: false, code: "payout_details_required" };
  const over = dates.data[0];
  return over
    ? {
        ok: false,
        code: "group_below_dates",
        detail: { date: cairoParts(over.departs_at).date, seats: over.allocated_seats },
      }
    : null;
}

const requestSchema = z.strictObject({
  tripId: tripIdSchema,
  kind: z.enum(["place", "activity", "meeting_point"]),
  name: z.string().trim().min(2).max(80),
});

/** "Not in the list?": the name goes to Leal and never to a page. */
export async function requestTripOption(input: unknown): Promise<ActionResult> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;
  const agencyId = guard.staff.agency?.id;
  // An admin adds a missing item to the lists instead of asking for it.
  if (!agencyId) return fail("forbidden");
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_option_request");

  const { error } = await guard.supabase.from("trip_option_requests").insert({
    agency_id: agencyId,
    trip_id: parsed.data.tripId,
    kind: parsed.data.kind,
    name: parsed.data.name,
  });
  if (error) {
    return error.code === "42501" ? fail("not_found") : refusal(error, "requestTripOption");
  }
  revalidatePath("/admin", "layout");
  return ok(undefined);
}

const reviewSchema = z.discriminatedUnion("decision", [
  z.strictObject({ mediaId: mediaIdSchema, decision: z.literal("approved") }),
  z.strictObject({
    mediaId: mediaIdSchema,
    decision: z.literal("rejected"),
    reason: z.enum(REJECT_REASONS),
  }),
]);

/**
 * An admin's answer to one photo or video. An approved photo takes its box over from the one it
 * replaces; when it was the last one missing, the waiting trip goes live.
 */
export async function reviewTripMedia(
  input: unknown,
): Promise<ActionResult<{ published: boolean; refused: Omit<PublishRefusal, "ok"> | null }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const answer = parsed.data;

  const { data, error } = await guard.supabase
    .from("trip_media")
    .update({
      review: answer.decision,
      reject_reason: answer.decision === "rejected" ? answer.reason : null,
    })
    .eq("id", answer.mediaId)
    .select("id, trip_id, kind, slot");
  if (error) return refusal(error, "reviewTripMedia");
  const item = data[0];
  if (!item) return fail("not_found");

  let published = false;
  let refused: Omit<PublishRefusal, "ok"> | null = null;
  if (answer.decision === "approved") {
    if (item.slot && item.slot !== "more") {
      const { data: replaced, error: replaceError } = await guard.supabase
        .from("trip_media")
        .delete()
        .eq("trip_id", item.trip_id)
        .eq("slot", item.slot)
        .eq("review", "approved")
        .neq("id", item.id)
        .select("storage_path");
      if (replaceError) return refusal(replaceError, "reviewTripMedia replace");
      await removeMediaFiles(
        guard.supabase,
        replaced.map((row) => row.storage_path),
        { tripId: item.trip_id },
      );
    }
    const result = await publishIfReady(guard.supabase, item.trip_id);
    if (result?.ok) published = true;
    else if (result) {
      refused = { code: result.code, detail: "detail" in result ? result.detail : undefined };
    }
  }

  revalidatePublicPages();
  revalidateStaff();
  if (!published) await pingTripPagesById(guard.supabase, { tripId: item.trip_id });
  return ok({ published, refused });
}

const featureSchema = z.strictObject({ tripId: tripIdSchema, featured: z.boolean() });

/** Marks a trip "Featured" on the home page. The old editor saves this with its other fields. */
export async function setTripFeatured(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = featureSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { data, error } = await guard.supabase
    .from("trips")
    .update({ is_featured: parsed.data.featured })
    .eq("id", parsed.data.tripId)
    .select("id");
  if (error) return refusal(error, "setTripFeatured");
  if (data.length === 0) return fail("not_found");
  revalidatePublicPages();
  revalidateStaff();
  return ok(undefined);
}
