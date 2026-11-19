import { platform } from "@/config/platform";
import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";

// The comparison address (spec 0008 AC-4): `?trips=<slug>,<slug>[,<slug>]`. Pure; shared by the page,
// the bar, the remove links, and the language switch.

/**
 * Slugs from the raw `trips` value: only the first parameter when repeated, split on commas, trimmed,
 * lowercased, deduplicated, invalid shapes dropped silently, the first 3 kept in the given order.
 */
export function parseCompareSlugs(raw: string | string[] | undefined): string[] {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return [];
  const slugs: string[] = [];
  for (const part of value.split(",")) {
    const slug = part.trim().toLowerCase();
    if (slug.length === 0 || slug.length > SLUG_MAX || !SLUG_PATTERN.test(slug)) continue;
    if (slugs.includes(slug)) continue;
    slugs.push(slug);
    if (slugs.length === platform.compareMax) break;
  }
  return slugs;
}

/** The comparison page address for these slugs, in order (no `trips` when there are none). */
export function compareHref(slugs: readonly string[]): string {
  return slugs.length === 0 ? "/compare" : `/compare?trips=${slugs.join(",")}`;
}
