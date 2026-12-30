"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireAdmin, requireListingEditor } from "@/lib/auth/session";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { cairoParts } from "@/lib/departures/time";
import { payoutDetailsOf } from "@/lib/payouts/queries";
import { pingTripPagesById } from "@/lib/seo/indexnow-pages";
import type { Database } from "@/lib/supabase/database.types";
import { mediaIdSchema, tripIdSchema } from "../schemas";
import { type Answers, answersSchema, typedKey } from "./answers";
import { takeOverBox } from "./box";
import { sameAnswers } from "./edit";
import { REJECT_REASONS } from "./lists";
import { loadTripForm, loadTripOptions, type TripForm } from "./load";
import { photoState } from "./photos";
import { publishForm, publishIfReady, type PublishRefusal } from "./publish";
import { loadTypedReviews, requestTypedReviews, typedApproved, typedTexts } from "./typed";
import { isComplete, offered, withoutUnasked } from "./questions";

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
    if (error.code === "23505") return alreadySaved(guard.supabase, tripId, answers);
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
  return saved ? ok({ version: saved.updated_at }) : alreadySaved(guard.supabase, tripId, answers);
}

/**
 * The stored draft is not the one this window last saw. When it already holds the same answers (a
 * save whose reply was lost on the way), nothing was overwritten and the window goes on from it.
 */
async function alreadySaved(
  supabase: SupabaseClient<Database>,
  tripId: string,
  sent: Answers,
): Promise<ActionResult<{ version: string }>> {
  const { data, error } = await supabase
    .from("trip_drafts")
    .select("answers, updated_at")
    .eq("trip_id", tripId)
    .maybeSingle();
  if (error) return refusal(error, "saveTripDraft read");
  return data && sameAnswers(data.answers as Answers, sent)
    ? ok({ version: data.updated_at })
    : fail("draft_changed");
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
  if (!isComplete(answers, offered(loaded.options, form.live))) return fail("trip_form_incomplete");
  const photos = photoState(answers, form.media);
  if (!photos.complete) return fail("trip_photos_needed");

  // Spec 0034: every activity the agency typed goes to Leal; the trip waits for those answers too.
  let reviews =
    typedTexts(answers).length > 0 ? await loadTypedReviews(guard.supabase, form.id) : {};
  if (typedTexts(answers).some((text) => reviews[typedKey(text)] === "declined")) {
    return fail("typed_activity_declined");
  }
  const asked = await requestTypedReviews(guard.supabase, form.id, answers, reviews);
  if (!asked.ok) return fail(asked.code);
  // An admin's own typed words are approved as they are asked about (the database decides that).
  if (guard.staff.role === "admin" && !typedApproved(answers, reviews)) {
    reviews = await loadTypedReviews(guard.supabase, form.id);
  }

  if (photos.approved && typedApproved(answers, reviews)) {
    const result = await publishForm(guard.supabase, form, loaded, guard.staff.userId);
    if (!result.ok) return result;
    revalidatePublicPages();
    revalidateStaff();
    return ok({ outcome: "live" });
  }

  // What would stop it later, when the photos pass and nobody is here to read a refusal.
  const later = await stopsPublishing(guard.supabase, form, answers, guard.staff.role === "admin");
  if (later) return later;

  // Only the answers that were just checked are sent: another window may have changed them.
  const { data: sent, error } = await guard.supabase
    .from("trip_drafts")
    .update({ submitted_at: new Date().toISOString() })
    .eq("trip_id", form.id)
    .eq("updated_at", parsed.data.version)
    .select("trip_id");
  if (error) return refusal(error, "submitTripForm");
  if (sent.length === 0) return fail("draft_changed");

  // The last photo may have passed while this ran, before the trip was in the line.
  const result = await publishIfReady(guard.supabase, form.id);
  if (result?.ok) revalidatePublicPages();
  revalidateStaff();
  if (result && !result.ok) return result;
  return ok({ outcome: result ? "live" : "waiting" });
}

/** The publishing rules of the database that do not depend on the photos (it checks them again). */
async function stopsPublishing(
  supabase: SupabaseClient<Database>,
  form: TripForm,
  answers: Answers,
  admin: boolean,
): Promise<PublishRefusal | null> {
  const [payout, dates] = await Promise.all([
    admin || form.status === "published" ? true : payoutDetailsOf(supabase, form.agencyId),
    supabase
      .from("departures")
      .select("departs_at, allocated_seats, adult_price_piasters, child_price_piasters")
      .eq("trip_id", form.id)
      .eq("status", "scheduled")
      .gt("departs_at", new Date().toISOString())
      .order("departs_at"),
  ]);
  if (dates.error) throw new Error(`stopsPublishing dates failed (${dates.error.code}).`);
  if (!payout) return { ok: false, code: "payout_details_required" };

  const dateOf = (row: { departs_at: string }) => cairoParts(row.departs_at).date;
  const over = dates.data.find((row) => row.allocated_seats > (answers.groupMax ?? 0));
  if (over) {
    const detail = { date: dateOf(over), seats: over.allocated_seats };
    return { ok: false, code: "group_below_dates", detail };
  }
  // A date's own price wins over the trip's, so a new trip price can turn one upside down.
  const adult = (answers.price ?? 0) * 100;
  const child = answers.children === "less" ? (answers.childPrice ?? 0) * 100 : null;
  const upsideDown = dates.data.find(
    (row) =>
      child !== null && (row.child_price_piasters ?? child) > (row.adult_price_piasters ?? adult),
  );
  return upsideDown
    ? { ok: false, code: "date_price_conflict", detail: { date: dateOf(upsideDown) } }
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

/** The file the admin looked at, so an answer never lands on another one. */
const looked = { mediaId: mediaIdSchema, path: z.string().max(200) };
const reviewSchema = z.discriminatedUnion("decision", [
  z.strictObject({
    ...looked,
    decision: z.literal("approved"),
    /** What the page said the photo should show (`photoSubject`): it is approved for that plan. */
    approvedFor: z
      .array(z.string().regex(/^(place|do|vehicle|stay|destination):[a-z0-9_-]{1,60}$/))
      .min(1)
      .max(40),
  }),
  z.strictObject({
    ...looked,
    decision: z.literal("rejected"),
    reason: z.enum(REJECT_REASONS),
  }),
]);

/**
 * An admin's answer to one photo or video. A photo is approved for the plan the admin saw beside it.
 * It takes its box over from the one it replaces; when it was the last one missing, the waiting trip
 * goes live.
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
      ...(answer.decision === "approved" ? { approved_for: answer.approvedFor } : {}),
    })
    .eq("id", answer.mediaId)
    .eq("storage_path", answer.path)
    .select("id, trip_id, slot, on_page, trip:trips!inner(status)");
  if (error) return refusal(error, "reviewTripMedia");
  const item = data[0];
  if (!item) return fail("not_found");

  let published = false;
  let refused: Omit<PublishRefusal, "ok"> | null = null;
  if (answer.decision === "approved") {
    await takeOverBox(guard.supabase, {
      id: item.id,
      tripId: item.trip_id,
      slot: item.slot,
      onPage: item.on_page,
      live: item.trip.status === "published",
    });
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

const typedReviewSchema = z.strictObject({
  id: z.uuid(),
  decision: z.enum(["approved", "declined"]),
});

/**
 * Spec 0034: an admin's answer to an activity an agency typed. Approved words may show on that trip's
 * page, so a trip waiting only for them goes live; declined ones take the trip out of the line, and
 * the form says why.
 */
export async function reviewTypedActivity(
  input: unknown,
): Promise<ActionResult<{ published: boolean; refused: Omit<PublishRefusal, "ok"> | null }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = typedReviewSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");

  const { data, error } = await guard.supabase
    .from("trip_typed_activities")
    .update({ status: parsed.data.decision })
    .eq("id", parsed.data.id)
    .select("trip_id");
  if (error) return refusal(error, "reviewTypedActivity");
  const item = data[0];
  if (!item) return fail("not_found");

  let published = false;
  let refused: Omit<PublishRefusal, "ok"> | null = null;
  if (parsed.data.decision === "approved") {
    const result = await publishIfReady(guard.supabase, item.trip_id);
    if (result?.ok) published = true;
    else if (result) {
      refused = { code: result.code, detail: "detail" in result ? result.detail : undefined };
    }
  } else {
    const { error: held } = await guard.supabase
      .from("trip_drafts")
      .update({ submitted_at: null, held_back: { code: "typed_activity_declined" } })
      .eq("trip_id", item.trip_id)
      .not("submitted_at", "is", null);
    if (held) return refusal(held, "reviewTypedActivity hold back");
  }
  if (published) revalidatePublicPages();
  revalidateStaff();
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
