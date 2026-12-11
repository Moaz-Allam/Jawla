import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/lib/observability/logger";
import type { Database } from "@/lib/supabase/database.types";

// Server helpers shared by the trip and agency media actions (spec 0003 AC-5, spec 0006 AC-7 and
// AC-8). Uploads go straight from the admin's browser to the `media` bucket; these clean up after a
// refused registration or a replaced file.

type Client = SupabaseClient<Database>;

/** Removes files from the `media` bucket; a failure is logged and leaves a harmless orphan. */
export async function removeMediaFiles(
  supabase: Client,
  paths: string[],
  context: Record<string, string>,
): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from("media").remove(paths);
  if (error) {
    // Never log the paths themselves (code standards: the PII scrubber misreads their digit runs).
    logger.error("media: removing files failed", {
      ...context,
      files: paths.length,
      code: error.name,
    });
  }
}

/**
 * Files of this upload that nothing uses. A refused registration removes only these: a replayed or
 * crafted call naming a registered file must never delete a live photo (security review 02a #1).
 * Agency files count as used by an agency media row or by any agency's logo (spec 0006).
 */
export async function unreferencedFiles(
  supabase: Client,
  files: string[],
  owner: "trip" | "agency",
): Promise<string[]> {
  if (files.length === 0) return [];
  const quoted = files.map((file) => `"${file}"`).join(",");
  const used = new Set<string | null>();

  const { data, error } = await supabase
    .from(owner === "trip" ? "trip_media" : "agency_media")
    .select("storage_path, poster_path")
    .or(`storage_path.in.(${quoted}),poster_path.in.(${quoted})`);
  if (error) throw new Error(`Checking media references failed (${error.code ?? "unknown"}).`);
  for (const row of data) {
    used.add(row.storage_path);
    used.add(row.poster_path);
  }

  if (owner === "agency") {
    const { data: logos, error: logoError } = await supabase
      .from("agencies")
      .select("logo_path")
      .in("logo_path", files);
    if (logoError) {
      throw new Error(`Checking logo references failed (${logoError.code ?? "unknown"}).`);
    }
    for (const row of logos) used.add(row.logo_path);
  }

  return files.filter((file) => !used.has(file));
}

/**
 * Owner 2026-12-11: the same cleanup across the calling agency's trip folders (row level security
 * returns its own trips only), since the database counts unused trip uploads per agency.
 */
export async function removeStaleTripUploads(
  supabase: Client,
  now: number = Date.now(),
): Promise<void> {
  try {
    const { data: trips, error: tripsError } = await supabase.from("trips").select("id");
    if (tripsError) throw new Error(tripsError.code ?? "unknown");
    for (const trip of trips) {
      const folder = `trips/${trip.id}`;
      const { data, error } = await supabase.storage.from("media").list(folder, { limit: 100 });
      if (error) throw new Error(error.name);
      const stale = data
        .filter((file) => {
          const created = file.created_at ? Date.parse(file.created_at) : NaN;
          return (
            file.id !== null && Number.isFinite(created) && now - created > STALE_AGENCY_UPLOAD_MS
          );
        })
        .map((file) => `${folder}/${file.name}`);
      await removeMediaFiles(supabase, await unreferencedFiles(supabase, stale, "trip"), {
        tripId: trip.id,
      });
    }
  } catch (error) {
    logger.warn("media: stale trip upload cleanup failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/** An agency upload left unused this long is abandoned (spec 0014 security review). */
export const STALE_AGENCY_UPLOAD_MS = 60 * 60 * 1000;

/**
 * Removes the agency's own unused files older than an hour. Called before every new upload: the
 * database lets an agency login hold only 4 unused files (spec 0014 security review), so an upload
 * abandoned halfway must not keep its place for long. Best effort: a failure is logged and never
 * blocks the upload, and the storage delete policy refuses any file still in use.
 */
export async function removeStaleAgencyUploads(
  supabase: Client,
  agencyId: string,
  now: number = Date.now(),
): Promise<void> {
  try {
    const folder = `agencies/${agencyId}`;
    const { data, error } = await supabase.storage.from("media").list(folder, { limit: 100 });
    if (error) throw new Error(error.name);
    const stale = data
      .filter((file) => {
        const created = file.created_at ? Date.parse(file.created_at) : NaN;
        return (
          file.id !== null && Number.isFinite(created) && now - created > STALE_AGENCY_UPLOAD_MS
        );
      })
      .map((file) => `${folder}/${file.name}`);
    await removeMediaFiles(supabase, await unreferencedFiles(supabase, stale, "agency"), {
      agencyId,
    });
  } catch (error) {
    logger.warn("media: stale upload cleanup failed", {
      agencyId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
