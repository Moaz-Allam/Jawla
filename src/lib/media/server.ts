import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { dbErrorCode } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import {
  deleteR2Object,
  headR2Object,
  R2NotConfiguredError,
  type R2Settings,
  r2Settings,
  type SignedUpload,
  signUpload,
} from "@/lib/storage/r2";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

// Server side of media uploads (spec 0003 AC-5, spec 0006 AC-7 and AC-8, spec 0014; spec 0027: the
// files live in Cloudflare R2). The flow for every upload:
//
//   1. reserveUploads   the caller's own session reserves each key in the database, which checks the
//                       folder, the name, the type and size for that kind of file, and an agency
//                       login's limit of 4 unused uploads; the server then signs one PUT per file
//                       for exactly that type and size (R2 refuses any other).
//   2. the browser PUTs each file straight to R2.
//   3. confirmUploads   the server looks each file up in R2 and confirms it (service role); only a
//                       confirmed file satisfies the guards, so a registration for a file that never
//                       arrived is refused (upload_missing).
//
// Deletes go through the database first (removeMediaFiles, removeStaleUploads, releaseTripFolder): it
// returns only the keys the caller may delete and that nothing uses, and those objects are then
// deleted from R2. A failed R2 delete is logged and leaves a harmless orphan.
// Never log the keys themselves (code standards: the PII scrubber misreads their digit runs).

type Client = SupabaseClient<Database>;

export type UploadFile = { path: string; contentType: string; byteSize: number };
export type UploadTicket = { path: string } & SignedUpload;

function storageSettings(context: Record<string, string>): R2Settings | null {
  try {
    return r2Settings();
  } catch (error) {
    if (error instanceof R2NotConfiguredError) {
      logger.error("media: storage is not configured", context);
      return null;
    }
    throw error;
  }
}

/**
 * Reserves the files in the caller's session and signs one upload for each. A refusal releases the
 * files this call already reserved and returns the database's code.
 */
export async function reserveUploads(
  supabase: Client,
  files: UploadFile[],
  context: Record<string, string>,
): Promise<ActionResult<UploadTicket[]>> {
  const settings = storageSettings(context);
  if (!settings) return fail("upload_unavailable");

  const reserved: string[] = [];
  for (const file of files) {
    const { error } = await supabase.schema("api").rpc("reserve_media_upload", {
      p_name: file.path,
      p_content_type: file.contentType,
      p_byte_size: file.byteSize,
    });
    if (error) {
      await removeMediaFiles(supabase, reserved, context);
      const code = dbErrorCode(error);
      if (code) return fail(code);
      if (error.code === "42501") return fail("forbidden");
      throw new Error(`Reserving an upload failed (${error.code ?? "unknown"}).`);
    }
    reserved.push(file.path);
  }

  return ok(
    files.map((file) => ({
      path: file.path,
      ...signUpload(file.path, file.contentType, file.byteSize, settings),
    })),
  );
}

/** The bare media type R2 reports (`image/jpeg; charset=…` → `image/jpeg`). */
function mediaType(value: string | null): string | null {
  const type = value?.split(";")[0]?.trim().toLowerCase();
  return type ? type : null;
}

/**
 * Confirms uploaded files: each is looked up in R2, and its type and size as R2 stores them are
 * recorded through the service role (the database refuses any that differ from the reservation).
 * A file that is missing or different stays unconfirmed, so the guard refuses its registration;
 * the sweep removes it once its hold is over. Each file is checked on its own, so one failed lookup
 * never leaves the next file (a video's poster) unchecked.
 */
export async function confirmUploads(
  paths: string[],
  context: Record<string, string>,
): Promise<void> {
  if (paths.length === 0) return;
  const settings = storageSettings(context);
  if (!settings) return;
  const admin = createAdminClient();
  for (const path of paths) {
    try {
      const found = await headR2Object(path, settings);
      const contentType = mediaType(found?.contentType ?? null);
      if (!found || !contentType || found.size < 1) {
        logger.warn("media: an upload is not in storage", { ...context });
        continue;
      }
      // Security review 2026-12-12: only Content-Type, Cache-Control, and Content-Length are
      // signed, so an uploader could add headers R2 stores and serves to every visitor. A file
      // stored with an encoding (a compressed "bomb" labelled as a photo) or a download disposition
      // is never confirmed.
      if (found.contentEncoding || found.contentDisposition) {
        logger.warn("media: an upload carries a header the site never sets", { ...context });
        continue;
      }
      const { error } = await admin.schema("api").rpc("confirm_media_upload", {
        p_name: path,
        p_content_type: contentType,
        p_byte_size: found.size,
      });
      if (error) {
        logger.warn("media: an upload does not match its reservation", {
          ...context,
          code: dbErrorCode(error) ?? error.code ?? "unknown",
        });
      }
    } catch (error) {
      logger.error("media: confirming an upload failed", {
        ...context,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }
}

/** Deletes released keys from R2; failures are logged and leave harmless orphans. */
async function deleteObjects(keys: string[], context: Record<string, string>): Promise<void> {
  if (keys.length === 0) return;
  const settings = storageSettings(context);
  if (!settings) return;
  const results = await Promise.allSettled(keys.map((key) => deleteR2Object(key, settings)));
  const failed = results.filter((result) => result.status === "rejected").length;
  if (failed > 0) {
    logger.error("media: removing files failed", { ...context, files: failed });
  }
}

/**
 * Removes files the caller may delete and nothing uses (an agency: its own folders; an admin: any).
 * Files still in use are kept, so a replayed or crafted call can never delete a live photo
 * (security review 02a #1). Best effort: a failure is logged.
 */
export async function removeMediaFiles(
  supabase: Client,
  paths: string[],
  context: Record<string, string>,
): Promise<void> {
  if (paths.length === 0) return;
  const { data, error } = await supabase
    .schema("api")
    .rpc("release_media_files", { p_names: paths });
  if (error) {
    logger.error("media: releasing files failed", { ...context, code: error.code ?? "unknown" });
    return;
  }
  await deleteObjects(data ?? [], context);
}

/**
 * Spec 0014 security review: removes unused uploads reserved more than 30 minutes ago (spec 0027
 * security review: no release takes a younger one). An agency login sweeps its own folder, its
 * trips' folders, and deleted trips' folders it reserved in; an admin every folder. Called before
 * every upload, since the database lets an agency login hold only 4 unused files. Best effort:
 * never blocks the upload.
 */
export async function removeStaleUploads(supabase: Client): Promise<void> {
  try {
    const { data, error } = await supabase.schema("api").rpc("release_stale_media_uploads");
    if (error) throw new Error(error.code ?? "unknown");
    await deleteObjects(data ?? [], {});
  } catch (error) {
    logger.warn("media: stale upload cleanup failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/**
 * Deletes the files that left custom trip offers (spec 0033 AC-10): removed photos, and those of offers
 * that were withdrawn or whose request closed. The database hands out only files that nothing uses.
 * Best effort: what stays is taken by the next call.
 */
export async function removeCustomOfferFiles(): Promise<void> {
  try {
    const { data, error } = await createAdminClient().schema("api").rpc("release_custom_media");
    if (error) throw new Error(error.code ?? "unknown");
    await deleteObjects(data ?? [], {});
  } catch (error) {
    logger.error("custom_offer.files_kept", {
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/**
 * Removes every file of a trip that was just deleted (its media rows went with it). Service role:
 * the caller's own delete proved the trip was theirs, and the database releases the folder only once
 * the trip is gone.
 */
export async function releaseTripFolder(tripId: string): Promise<void> {
  const context = { tripId };
  try {
    const { data, error } = await createAdminClient()
      .schema("api")
      .rpc("release_media_folder", { p_trip_id: tripId });
    if (error) throw new Error(error.code ?? "unknown");
    await deleteObjects(data ?? [], context);
  } catch (error) {
    logger.error("deleteTrip: removing the trip's files failed", {
      ...context,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
