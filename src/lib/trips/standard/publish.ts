import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type ActionResult, ok } from "@/lib/actions/result";
import { type DbErrorDetail, dbError } from "@/lib/db/errors";
import { removeMediaFiles } from "@/lib/media/server";
import { logger } from "@/lib/observability/logger";
import { pingTripPagesById } from "@/lib/seo/indexnow-pages";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";
import { compose } from "./compose";
import { deriveFields } from "./derive";
import { type LoadedOptions, loadTripForm, loadTripOptions, type TripForm } from "./load";
import { photoState } from "./photos";
import { isComplete, offered, withoutUnasked } from "./questions";
import { loadTypedReviews, typedApproved, typedTexts } from "./typed";
import { tripWords } from "./words";

// Turns finished answers into a live page (spec 0031): the server writes the sentences in both
// languages and puts them on the trip through `api.apply_trip_form`, which only the secret key may
// call. The callers have checked who is asking; the database checks that person again.

type Client = SupabaseClient<Database>;

export type PublishRefusal = { ok: false; code: string; detail?: DbErrorDetail };
export type PublishResult = ActionResult<{ slug: string }> | PublishRefusal;

/** Checks the answers and the photos once more, then writes the page and publishes it. */
export async function publishForm(
  supabase: Client,
  form: TripForm,
  { options: all, destinationIds }: LoadedOptions,
  userId: string,
): Promise<PublishResult> {
  const options = offered(all, form.live);
  const answers = withoutUnasked(form.answers, options);
  if (!isComplete(answers, options)) return { ok: false, code: "trip_form_incomplete" };
  if (!photoState(answers, form.media).approved) return { ok: false, code: "trip_photos_needed" };
  // Spec 0034: Leal approved every activity the agency typed (the database checks it again).
  if (!(await typedReady(answers, form.id))) return { ok: false, code: "typed_activity_unchecked" };

  const [en, ar] = await Promise.all([tripWords("en"), tripWords("ar")]);
  const page = {
    en: compose(answers, options, "en", en),
    ar: compose(answers, options, "ar", ar),
  };
  const { destination_slug: destination, ...fields } = deriveFields(answers, options, page, {
    en,
    ar,
  });
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("apply_trip_form", {
      p_user_id: userId,
      p_trip_id: form.id,
      p_answers: answers as Json,
      p_page: page as Json,
      p_fields: { ...fields, destination_id: destinationIds.get(destination ?? "") } as Json,
      p_publish: true,
      // Refused when an answer changed since `form` was read: only what was checked goes live.
      ...(form.version === null ? {} : { p_draft_version: form.version }),
    });
  if (error) {
    const known = dbError(error);
    if (known) return { ok: false, ...known };
    throw new Error(`apply_trip_form failed (${error.code ?? "unknown"}).`);
  }

  // Spec 0034: the dates planned in the Pricing step go on sale now. One that can no longer be sold
  // (passed, or there already) is left out; the agency sees the dates box from here on.
  try {
    await planDates(supabase, form.id, form.answers);
  } catch (cause) {
    logger.error("trip_form.planned_dates_failed", {
      trip_id: form.id,
      error: cause instanceof Error ? cause.message : "unknown",
    });
  }

  // The page is live already: an old photo that stays behind is not on it, so it never fails this.
  try {
    await dropOldPhotos(supabase, form.id);
  } catch (cause) {
    logger.error("trip_form.old_photos_kept", {
      trip_id: form.id,
      error: cause instanceof Error ? cause.message : "unknown",
    });
  }
  await pingTripPagesById(supabase, { tripId: form.id });
  return ok({ slug: (data as { slug: string }).slug });
}

/** Spec 0034: Leal approved every typed activity; read with the secret key, only when there is one. */
async function typedReady(answers: TripForm["answers"], tripId: string): Promise<boolean> {
  if (typedTexts(answers).length === 0) return true;
  return typedApproved(answers, await loadTypedReviews(createAdminClient(), tripId));
}

/**
 * Spec 0034: turns the dates planned in the Pricing step into departures, with the caller's session
 * (RLS, the departures guard and the audit apply), at the form's time and group size, each with its
 * own price or the trip's. Then the draft forgets them, so publishing again never brings one back.
 */
async function planDates(supabase: Client, tripId: string, answers: TripForm["answers"]) {
  const dates = answers.dates ?? [];
  if (dates.length === 0 || !answers.start || !answers.groupMax) return;
  const groups = new Map<string, { adult: number | null; child: number | null; days: string[] }>();
  for (const date of dates) {
    const adult = date.price === undefined ? null : date.price * 100;
    const child = date.childPrice === undefined ? null : date.childPrice * 100;
    const key = `${adult}:${child}`;
    const group = groups.get(key) ?? { adult, child, days: [] };
    group.days.push(date.day);
    groups.set(key, group);
  }
  const kept = new Set<string>();
  for (const group of groups.values()) {
    // One call per date, so one that cannot be sold any more leaves the others on sale.
    for (const day of group.days) {
      const { error } = await supabase.rpc("create_departures", {
        p_trip_id: tripId,
        p_dates: [day],
        p_local_time: answers.start,
        p_seats: answers.groupMax,
        ...(group.adult === null ? {} : { p_adult_price: group.adult }),
        ...(group.child === null ? {} : { p_child_price: group.child }),
      });
      if (error) {
        // Kept on the draft, so the agency still sees it and can add it from the dates panel.
        kept.add(day);
        logger.warn("trip_form.planned_date_skipped", { trip_id: tripId, code: error.message });
      }
    }
  }
  const { data: draft, error } = await supabase
    .from("trip_drafts")
    .select("answers, updated_at")
    .eq("trip_id", tripId)
    .maybeSingle();
  if (error) throw new Error(`Reading the draft failed (${error.code ?? "unknown"}).`);
  if (!draft || typeof draft.answers !== "object" || draft.answers === null) return;
  const { dates: planned, ...rest } = draft.answers as Record<string, unknown>;
  if (planned === undefined) return;
  const left = Array.isArray(planned)
    ? planned.filter((date) => kept.has((date as { day?: string } | null)?.day ?? ""))
    : [];
  const { error: failed } = await supabase
    .from("trip_drafts")
    .update({
      answers: (left.length > 0 ? { ...rest, dates: left } : rest) as { [key: string]: Json },
    })
    .eq("trip_id", tripId)
    .eq("updated_at", draft.updated_at);
  if (failed) throw new Error(`Clearing planned dates failed (${failed.code ?? "unknown"}).`);
}

/**
 * What the new page replaced: photos from before the form (they fill no box), and in each named box
 * the approved photo of an earlier plan, once the box has one that is on the page.
 */
async function dropOldPhotos(supabase: Client, tripId: string): Promise<void> {
  const { data: photos, error } = await supabase
    .from("trip_media")
    .select("id, slot, review, on_page")
    .eq("trip_id", tripId)
    .eq("kind", "photo");
  if (error) throw new Error(`Reading old photos failed (${error.code ?? "unknown"}).`);
  const shown = new Set(photos.filter((row) => row.on_page).map((row) => row.slot));
  const old = photos.filter(
    (row) =>
      row.slot === null ||
      (row.slot !== "more" && row.review === "approved" && !row.on_page && shown.has(row.slot)),
  );
  if (old.length === 0) return;
  const { data: removed, error: failed } = await supabase
    .from("trip_media")
    .delete()
    .in(
      "id",
      old.map((row) => row.id),
    )
    .select("storage_path");
  if (failed) throw new Error(`Removing old photos failed (${failed.code ?? "unknown"}).`);
  await removeMediaFiles(
    supabase,
    removed.map((row) => row.storage_path),
    { tripId },
  );
}

/**
 * After a photo passed: a trip whose agency already pressed Publish goes live by itself, in the name
 * of the person who sent it. Null when the trip is not waiting or still lacks something. A refusal
 * takes the trip out of the waiting line and is kept on the draft, because nobody may be here to read
 * it: the form shows it and offers to publish again.
 */
export async function publishIfReady(
  supabase: Client,
  tripId: string,
): Promise<PublishResult | null> {
  const form = await loadTripForm(supabase, tripId);
  if (!form?.submittedAt || !form.submittedBy) return null;
  const loaded = await loadTripOptions(supabase);
  const asked = withoutUnasked(form.answers, loaded.options);
  if (!photoState(asked, form.media).approved) return null;
  // Spec 0034: it also waits for Leal's word on every typed activity.
  if (!(await typedReady(asked, tripId))) return null;
  let result: PublishResult;
  try {
    result = await publishForm(supabase, form, loaded, form.submittedBy);
  } catch (cause) {
    logger.error("trip_form.publish_failed", {
      trip_id: tripId,
      error: cause instanceof Error ? cause.message : "unknown",
    });
    result = { ok: false, code: "unexpected" };
  }
  if (result.ok) return result;
  // An answer changed meanwhile, which already took the trip out of the line.
  if (result.code === "draft_changed") return null;
  // "Not found" is about the login that sent it (switched off since), not about the trip.
  const code = result.code === "not_found" ? "unexpected" : result.code;
  const detail = "detail" in result ? result.detail : undefined;
  const { error } = await supabase
    .from("trip_drafts")
    .update({ submitted_at: null, held_back: { code, ...(detail ? { detail } : {}) } })
    .eq("trip_id", tripId)
    .eq("updated_at", form.version ?? "");
  if (error) throw new Error(`Holding a trip back failed (${error.code ?? "unknown"}).`);
  return { ok: false, code, ...(detail ? { detail } : {}) };
}
