import "server-only";
import { cache } from "react";
import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";
import { createPublicClient } from "@/lib/supabase/public";
import type { AgencyMediaItem } from "./profile";

// Agency page reads (spec 0006 AC-4, AC-9, AC-10). Anonymous, cookie free, explicit columns: row level
// security returns nothing for a disabled agency and its media, and `select *` fails for anon by
// design. The listing itself comes from the discovery pages' visible trips read.

export type AgencyProfile = {
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  logoPath: string | null;
  about: string | null;
  officeArea: string | null;
  foundedYear: number | null;
  tagline: string | null;
  /** Slice 08b, AC-18: the header's Verified Provider mark shows while this is set. */
  verifiedAt: string | null;
};

/** One active agency by slug, or null (unknown, malformed, or disabled: the page is the 404). */
export const loadAgencyBySlug = cache(async (slug: string): Promise<AgencyProfile | null> => {
  if (slug.length > SLUG_MAX || !SLUG_PATTERN.test(slug)) return null;
  const { data, error } = await createPublicClient()
    .from("agencies")
    .select(
      "id, slug, name, name_ar, logo_path, about, office_area, founded_year, tagline, verified_at",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`loadAgencyBySlug failed (${error.code ?? "unknown"}).`);
  if (!data) return null;
  return {
    id: data.id,
    slug: data.slug,
    name: data.name,
    nameAr: data.name_ar,
    logoPath: data.logo_path,
    about: data.about,
    officeArea: data.office_area,
    foundedYear: data.founded_year,
    tagline: data.tagline,
    verifiedAt: data.verified_at,
  };
});

/** AC-9: the agency's photos and videos in the admin's order. */
export const loadAgencyMedia = cache(async (agencyId: string): Promise<AgencyMediaItem[]> => {
  const { data, error } = await createPublicClient()
    .from("agency_media")
    .select("id, kind, storage_path, poster_path, width, height, caption")
    .eq("agency_id", agencyId)
    .order("position")
    .order("created_at");
  if (error) throw new Error(`loadAgencyMedia failed (${error.code ?? "unknown"}).`);
  return data.map((row) => ({
    id: row.id,
    kind: row.kind === "video" ? "video" : "photo",
    storagePath: row.storage_path,
    posterPath: row.poster_path,
    width: row.width,
    height: row.height,
    caption: row.caption,
  }));
});
