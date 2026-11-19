import { z } from "zod";
import { platform } from "@/config/platform";
import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";

// The visitor's comparison picks (spec 0008 AC-2): at most 3 `{ slug, title }`, oldest first, kept
// in the browser. Pure; the store in `src/components/compare/compare-store.ts` persists them.

export const COMPARE_STORAGE_KEY = "leal_compare";

export type Pick = { slug: string; title: string };

const picksSchema = z
  .array(
    z.object({
      slug: z.string().max(SLUG_MAX).regex(SLUG_PATTERN),
      title: z.string().min(1).max(120),
    }),
  )
  .max(platform.compareMax)
  .refine((picks) => new Set(picks.map((pick) => pick.slug)).size === picks.length);

/** Stored JSON as picks; anything invalid (bad JSON, shape, too many, duplicates) is no picks. */
export function parseStoredPicks(raw: string | null): Pick[] {
  if (!raw) return [];
  try {
    const parsed = picksSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.map(({ slug, title }) => ({ slug, title })) : [];
  } catch {
    return [];
  }
}

export type ToggleResult = {
  picks: Pick[];
  /** Set when adding pushed out the oldest pick. */
  replaced: { old: Pick; added: Pick } | null;
  /** True when the trip was added (false when the press removed it). */
  added: boolean;
};

/** A toggle press: removes a picked trip, else adds it, replacing the oldest when 3 are picked. */
export function togglePick(picks: readonly Pick[], pick: Pick): ToggleResult {
  if (picks.some((existing) => existing.slug === pick.slug)) {
    return {
      picks: picks.filter((existing) => existing.slug !== pick.slug),
      replaced: null,
      added: false,
    };
  }
  if (picks.length < platform.compareMax) {
    return { picks: [...picks, pick], replaced: null, added: true };
  }
  const [old, ...rest] = picks;
  return { picks: [...rest, pick], replaced: { old: old!, added: pick }, added: true };
}

/** The picks without these slugs (a dropped or removed trip). */
export function withoutSlugs(picks: readonly Pick[], slugs: readonly string[]): Pick[] {
  return picks.filter((pick) => !slugs.includes(pick.slug));
}
