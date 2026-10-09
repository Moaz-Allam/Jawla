"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import type { Database } from "@/lib/supabase/database.types";
import { moveInOrder } from "./content";
import {
  addTripMediaSchema,
  MEDIA_LIMITS,
  MEDIA_RULES,
  mediaIdSchema,
  moveTripMediaSchema,
  prepareMediaUploadSchema,
  updateMediaCaptionSchema,
} from "./schemas";

// Trip media actions (spec 0003 AC-5, upload flow). prepareMediaUpload checks the limits and returns
// a fresh server generated path; the browser uploads the file there with the admin's own session;
// addTripMedia inserts the row, whose guard verifies the stored file (type, size, folder) under the
// trip's row lock. Deletes remove the row first (audited), then the files.

type Client = SupabaseClient<Database>;

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function revalidateAdmin() {
  revalidatePath("/admin", "layout");
}

async function removeFiles(supabase: Client, paths: string[], context: Record<string, string>) {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from("media").remove(paths);
  if (error) {
    logger.error("trip media: removing files failed", {
      ...context,
      files: paths.length,
      code: error.name,
    });
  }
}

export type PreparedUpload = { path: string; posterPath: string | null };

/** A fresh path for one upload (plus one for a video's poster), after the limit check. */
export async function prepareMediaUpload(input: unknown): Promise<ActionResult<PreparedUpload>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = prepareMediaUploadSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { id: tripId, kind } = parsed.data;

  const { data: trip, error: tripError } = await guard.supabase
    .from("trips")
    .select("id")
    .eq("id", tripId)
    .maybeSingle();
  if (tripError) return refusal(tripError, "prepareMediaUpload trip");
  if (!trip) return fail("not_found");

  const { count, error } = await guard.supabase
    .from("trip_media")
    .select("id", { count: "exact", head: true })
    .eq("trip_id", tripId)
    .eq("kind", kind);
  if (error) return refusal(error, "prepareMediaUpload count");
  if ((count ?? 0) >= MEDIA_LIMITS[kind]) return fail("media_limit");

  const name = crypto.randomUUID();
  return ok({
    path: `trips/${tripId}/${name}.${MEDIA_RULES[kind].extension}`,
    posterPath: kind === "video" ? `trips/${tripId}/${name}-poster.jpg` : null,
  });
}

/**
 * Files of this upload that no media row uses. A refused insert removes only these: a replayed or
 * crafted call naming a registered file must never delete a live photo (security review 02a #1).
 */
async function unreferencedFiles(supabase: Client, files: string[]): Promise<string[]> {
  const quoted = files.map((file) => `"${file}"`).join(",");
  const { data, error } = await supabase
    .from("trip_media")
    .select("storage_path, poster_path")
    .or(`storage_path.in.(${quoted}),poster_path.in.(${quoted})`);
  if (error) throw new Error(`Checking media references failed (${error.code ?? "unknown"}).`);
  const used = new Set(data.flatMap((row) => [row.storage_path, row.poster_path]));
  return files.filter((file) => !used.has(file));
}

/** Records an uploaded file. On a refusal the uploaded file (and poster) is removed again. */
export async function addTripMedia(input: unknown): Promise<ActionResult<{ id: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = addTripMediaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const media = parsed.data;
  const files = [media.path, ...(media.posterPath ? [media.posterPath] : [])];

  const { data, error } = await guard.supabase
    .from("trip_media")
    .insert({
      trip_id: media.tripId,
      kind: media.kind,
      storage_path: media.path,
      poster_path: media.posterPath,
      width: media.width,
      height: media.height,
    })
    .select("id")
    .single();
  if (error) {
    await removeFiles(guard.supabase, await unreferencedFiles(guard.supabase, files), {
      tripId: media.tripId,
    });
    return refusal(error, "addTripMedia");
  }

  revalidateAdmin();
  return ok({ id: data.id });
}

/** Captions are photos only; they are the photo's alt text. */
export async function updateMediaCaption(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = updateMediaCaptionSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("trip_media")
    .update({ caption: parsed.data.caption })
    .eq("id", parsed.data.mediaId)
    .eq("kind", "photo")
    .select("id");
  if (error) return refusal(error, "updateMediaCaption");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  return ok(undefined);
}

/**
 * Moves one item up or down: renumbers the trip's media 0 to n minus 1 in the current order, then
 * swaps the two neighbours. Only positions change, which writes no audit entry.
 */
export async function moveTripMedia(input: unknown): Promise<ActionResult<{ order: string[] }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = moveTripMediaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data: item, error: itemError } = await guard.supabase
    .from("trip_media")
    .select("trip_id")
    .eq("id", parsed.data.mediaId)
    .maybeSingle();
  if (itemError) return refusal(itemError, "moveTripMedia item");
  if (!item) return fail("not_found");

  const { data: rows, error: listError } = await guard.supabase
    .from("trip_media")
    .select("id, position")
    .eq("trip_id", item.trip_id)
    .order("position")
    .order("created_at");
  if (listError) return refusal(listError, "moveTripMedia list");

  const order = moveInOrder(
    rows.map((row) => row.id),
    parsed.data.mediaId,
    parsed.data.direction,
  );

  const current = new Map(rows.map((row) => [row.id, row.position]));
  for (const [position, id] of order.entries()) {
    if (current.get(id) === position) continue;
    const { error } = await guard.supabase.from("trip_media").update({ position }).eq("id", id);
    if (error) return refusal(error, "moveTripMedia update");
  }

  revalidateAdmin();
  return ok({ order });
}

/** Deletes the row (refused for the last photo of a published trip), then its files. */
export async function deleteTripMedia(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const mediaId = mediaIdSchema.safeParse(
    typeof input === "object" && input !== null ? (input as { mediaId?: unknown }).mediaId : null,
  );
  if (!mediaId.success) return fail("not_found");

  const { data, error } = await guard.supabase
    .from("trip_media")
    .delete()
    .eq("id", mediaId.data)
    .select("trip_id, storage_path, poster_path");
  if (error) return refusal(error, "deleteTripMedia");
  const removed = data[0];
  if (!removed) return fail("not_found");

  await removeFiles(
    guard.supabase,
    [removed.storage_path, ...(removed.poster_path ? [removed.poster_path] : [])],
    { tripId: removed.trip_id, mediaId: mediaId.data },
  );
  revalidateAdmin();
  return ok(undefined);
}
