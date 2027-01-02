"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireListingEditor } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import {
  confirmUploads,
  removeMediaFiles,
  removeStaleUploads,
  reserveUploads,
} from "@/lib/media/server";
import { pingTripPagesById } from "@/lib/seo/indexnow-pages";
import type { PreparedUpload } from "@/lib/media/types";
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
import { takeOverBox } from "./standard/box";
import { holdsMany, type PhotoBox } from "./standard/lists";
import { publishIfReady } from "./standard/publish";

// Trip media actions (spec 0003 AC-5, upload flow; spec 0027: files live in Cloudflare R2).
// prepareMediaUpload checks the limits, reserves a fresh server generated path in the caller's
// session, and returns an upload signed for exactly that type and size; the browser PUTs the file
// there; addTripMedia confirms the stored file, then inserts the row, whose guard checks the confirmed
// file (type, size, folder) under the trip's row lock. Deletes remove the row first (audited), then
// the files. Owner 2026-12-11: an agency login runs these for its own trips (row level security, the
// reservation, and the guards check again); the database lets it hold at most 4 unused uploads.

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function revalidateAdmin() {
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
}

/** A fresh, signed upload (plus one for a video's poster), after the limit check. */
export async function prepareMediaUpload(input: unknown): Promise<ActionResult<PreparedUpload>> {
  const guard = await requireListingEditor();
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

  // The same limits as the database (spec 0031: boxes hold a waiting photo beside the live one).
  const boxed = kind === "photo" && parsed.data.boxed;
  const stored = guard.supabase
    .from("trip_media")
    .select("id", { count: "exact", head: true })
    .eq("trip_id", tripId)
    .eq("kind", kind);
  const { count, error } = await (boxed ? stored.not("slot", "is", null) : stored.is("slot", null));
  if (error) return refusal(error, "prepareMediaUpload count");
  if ((count ?? 0) >= MEDIA_LIMITS[kind] * (boxed ? 2 : 1)) return fail("media_limit");
  // Every editor sweeps first (an admin every folder): rows held back 30 minutes go here.
  await removeStaleUploads(guard.supabase);

  const name = crypto.randomUUID();
  const rule = MEDIA_RULES[kind];
  const files = [
    {
      path: `trips/${trip.id}/${name}.${rule.extension}`,
      contentType: rule.contentType,
      byteSize: parsed.data.byteSize,
    },
  ];
  if (kind === "video" && parsed.data.posterBytes) {
    files.push({
      path: `trips/${trip.id}/${name}-poster.jpg`,
      contentType: MEDIA_RULES.poster.contentType,
      byteSize: parsed.data.posterBytes,
    });
  }
  const reserved = await reserveUploads(guard.supabase, files, { tripId: trip.id });
  if (!reserved.ok) return reserved;
  const [file, poster] = reserved.data;
  if (!file) throw new Error("prepareMediaUpload reserved no file.");
  return ok({ file, poster: poster ?? null });
}

/**
 * Records an uploaded file once storage confirms it. On a refusal the uploaded file (and poster) is
 * removed again, unless something already uses it.
 */
export async function addTripMedia(input: unknown): Promise<ActionResult<{ id: string }>> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const parsed = addTripMediaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const media = parsed.data;
  const files = [media.path, ...(media.posterPath ? [media.posterPath] : [])];
  await confirmUploads(files, { tripId: media.tripId });

  const { data, error } = await guard.supabase
    .from("trip_media")
    .insert({
      trip_id: media.tripId,
      kind: media.kind,
      storage_path: media.path,
      poster_path: media.posterPath,
      width: media.width,
      height: media.height,
      slot: media.slot,
    })
    .select("id, review, on_page, trip:trips!inner(status)")
    .single();
  if (error) {
    // The database releases only files nothing uses (security review 02a #1).
    await removeMediaFiles(guard.supabase, files, { tripId: media.tripId });
    return refusal(error, "addTripMedia");
  }
  if (media.slot) {
    await settleBox(guard.supabase, {
      id: data.id,
      tripId: media.tripId,
      slot: media.slot,
      approved: data.review === "approved",
      onPage: data.on_page,
      live: data.trip.status === "published",
    });
  }

  revalidateAdmin();
  // SEO and GEO plan §10: photos and videos change the public trip page.
  await pingTripPagesById(guard.supabase, { tripId: media.tripId });
  return ok({ id: data.id });
}

/**
 * Spec 0031: a new photo in a box replaces the ones nobody sees (waiting or sent back). The approved
 * one stays on the page until the new one passes; an admin's own upload passes at once, and may be
 * the last thing a waiting trip needed.
 */
async function settleBox(
  supabase: SupabaseClient<Database>,
  photo: {
    id: string;
    tripId: string;
    slot: PhotoBox;
    approved: boolean;
    onPage: boolean;
    live: boolean;
  },
): Promise<void> {
  if (!holdsMany(photo.slot)) {
    const { data, error } = await supabase
      .from("trip_media")
      .delete()
      .eq("trip_id", photo.tripId)
      .eq("slot", photo.slot)
      .neq("id", photo.id)
      .in("review", ["pending", "rejected"])
      .select("storage_path");
    if (error) throw new Error(`Replacing a box photo failed (${error.code ?? "unknown"}).`);
    await removeMediaFiles(
      supabase,
      data.map((row) => row.storage_path),
      { tripId: photo.tripId },
    );
  }
  if (!photo.approved) return;
  await takeOverBox(supabase, photo);
  await publishIfReady(supabase, photo.tripId);
}

/** Captions are photos only; they are the photo's alt text. */
export async function updateMediaCaption(input: unknown): Promise<ActionResult> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const parsed = updateMediaCaptionSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("trip_media")
    .update({ caption: parsed.data.caption })
    .eq("id", parsed.data.mediaId)
    .eq("kind", "photo")
    .select("id, trip_id");
  if (error) return refusal(error, "updateMediaCaption");
  const changed = data[0];
  if (!changed) return fail("not_found");

  revalidateAdmin();
  await pingTripPagesById(guard.supabase, { tripId: changed.trip_id });
  return ok(undefined);
}

/**
 * Moves one item up or down: renumbers the trip's media 0 to n minus 1 in the current order, then
 * swaps the two neighbours. Only positions change, which writes no audit entry.
 */
export async function moveTripMedia(input: unknown): Promise<ActionResult<{ order: string[] }>> {
  const guard = await requireListingEditor();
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
  await pingTripPagesById(guard.supabase, { tripId: item.trip_id });
  return ok({ order });
}

/** Deletes the row (refused for the last photo of a published trip), then its files. */
export async function deleteTripMedia(input: unknown): Promise<ActionResult> {
  const guard = await requireListingEditor();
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

  await removeMediaFiles(
    guard.supabase,
    [removed.storage_path, ...(removed.poster_path ? [removed.poster_path] : [])],
    { tripId: removed.trip_id, mediaId: mediaId.data },
  );
  revalidateAdmin();
  await pingTripPagesById(guard.supabase, { tripId: removed.trip_id });
  return ok(undefined);
}
