"use server";

import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireAdmin } from "@/lib/auth/session";
import { logger } from "@/lib/observability/logger";
import { R2NotConfiguredError, type R2Settings, r2Settings } from "@/lib/storage/r2";
import { supabaseUrl } from "@/lib/supabase/env";
import { copyLegacyMediaFiles, type LegacyCopyResult } from "./legacy-copy";

// Spec 0027: an admin copies the files the site uses from the old Supabase bucket to R2 (see
// ./legacy-copy.ts). Reads the paths with the admin's own session (RLS lets an admin read them all).

export async function copyOldMediaToR2(): Promise<ActionResult<LegacyCopyResult>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  let settings: R2Settings;
  try {
    settings = r2Settings();
  } catch (error) {
    if (error instanceof R2NotConfiguredError) return fail("upload_unavailable");
    throw error;
  }

  const db = guard.supabase;
  const [agencies, agencyMedia, tripMedia, destinations, site] = await Promise.all([
    db.from("agencies").select("logo_path").not("logo_path", "is", null),
    db.from("agency_media").select("storage_path, poster_path"),
    db.from("trip_media").select("storage_path, poster_path"),
    db.from("destinations").select("image_path").not("image_path", "is", null),
    db.from("site_settings").select("hero_image_path"),
  ]);
  for (const read of [agencies, agencyMedia, tripMedia, destinations, site]) {
    if (read.error)
      throw new Error(`copyOldMediaToR2 read failed (${read.error.code ?? "unknown"}).`);
  }

  const keys = [
    ...(agencies.data ?? []).map((row) => row.logo_path),
    ...(agencyMedia.data ?? []).flatMap((row) => [row.storage_path, row.poster_path]),
    ...(tripMedia.data ?? []).flatMap((row) => [row.storage_path, row.poster_path]),
    ...(destinations.data ?? []).map((row) => row.image_path),
    ...(site.data ?? []).map((row) => row.hero_image_path),
  ].filter((key): key is string => typeof key === "string" && key.length > 0);

  const result = await copyLegacyMediaFiles(keys, supabaseUrl(), settings);
  // Counts only: never the keys (code standards).
  logger.info("media: old files copied to R2", { ...result });
  return ok(result);
}
