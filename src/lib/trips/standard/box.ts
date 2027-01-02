import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { removeMediaFiles } from "@/lib/media/server";
import type { Database } from "@/lib/supabase/database.types";
import { holdsMany } from "./lists";

/**
 * Spec 0031: an approved photo takes its box over. On a live trip the old photo stays while the new
 * one shows a plan that is not on the page yet: publishing that plan removes it (`dropOldPhotos`).
 * `more` and each day (spec 0040) hold several photos, so nothing is replaced there.
 */
export async function takeOverBox(
  supabase: SupabaseClient<Database>,
  photo: { id: string; tripId: string; slot: string | null; onPage: boolean; live: boolean },
): Promise<void> {
  if (!photo.slot || holdsMany(photo.slot)) return;
  const others = supabase
    .from("trip_media")
    .delete()
    .eq("trip_id", photo.tripId)
    .eq("slot", photo.slot)
    .eq("review", "approved")
    .neq("id", photo.id);
  const { data, error } = await (
    photo.onPage || !photo.live ? others : others.eq("on_page", false)
  ).select("storage_path");
  if (error) throw new Error(`Replacing a box photo failed (${error.code ?? "unknown"}).`);
  await removeMediaFiles(
    supabase,
    data.map((row) => row.storage_path),
    { tripId: photo.tripId },
  );
}
