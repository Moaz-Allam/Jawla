import type { ExtraCost, InclusionKey, ItineraryStep } from "./schemas";
import { INCLUSION_KEYS } from "./schemas";

// Shaping stored trip content for the page (spec 0003 AC-11, AC-12). Pure functions, unit tested.

/** Plain text → paragraphs: a blank line starts a new one; single line breaks stay inside. */
export function paragraphs(text: string | null): string[] {
  if (!text) return [];
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}

export type ItineraryGroups = {
  /** Steps without a day, shown first, in the order entered. */
  undated: ItineraryStep[];
  /** One group per day, by day number; steps in the order entered. */
  days: { day: number; steps: ItineraryStep[] }[];
};

export function groupItinerary(steps: readonly ItineraryStep[]): ItineraryGroups {
  const undated: ItineraryStep[] = [];
  const byDay = new Map<number, ItineraryStep[]>();
  for (const step of steps) {
    if (step.day === undefined) {
      undated.push(step);
      continue;
    }
    const group = byDay.get(step.day) ?? [];
    group.push(step);
    byDay.set(step.day, group);
  }
  const days = [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, daySteps]) => ({ day, steps: daySteps }));
  return { undated, days };
}

export type GalleryInput = {
  id: string;
  kind: "photo" | "video";
  position: number;
  created_at: string;
};

export type GalleryItem<T extends GalleryInput> = T & {
  /** 1 based among photos only (alt text "<title>, photo N"); null for videos. */
  photoNumber: number | null;
};

/**
 * Stored order is `position, created_at`. The cover is the first photo in that order; the gallery is
 * the cover, then every other photo and video in order.
 */
export function galleryOrder<T extends GalleryInput>(media: readonly T[]): GalleryItem<T>[] {
  const ordered = [...media].sort(
    (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
  );
  const coverIndex = ordered.findIndex((item) => item.kind === "photo");
  const items =
    coverIndex <= 0
      ? ordered
      : [ordered[coverIndex]!, ...ordered.slice(0, coverIndex), ...ordered.slice(coverIndex + 1)];
  let photos = 0;
  return items.map((item) => ({
    ...item,
    photoNumber: item.kind === "photo" ? ++photos : null,
  }));
}

export type InclusionFields = Record<`incl_${InclusionKey}`, "included" | "not_included" | null>;

/** Checklist items with the given state, in the fixed checklist order. Not stated items are left out. */
export function inclusionsWith(
  trip: InclusionFields,
  state: "included" | "not_included",
): InclusionKey[] {
  return INCLUSION_KEYS.filter((key) => trip[`incl_${key}`] === state);
}

/** Mandatory costs first, then optional, each in the order entered (AC-11). */
export function sortExtraCosts(costs: readonly ExtraCost[]): {
  mandatory: ExtraCost[];
  optional: ExtraCost[];
} {
  return {
    mandatory: costs.filter((cost) => cost.mandatory === true),
    optional: costs.filter((cost) => cost.mandatory !== true),
  };
}

export function hasMandatoryCosts(costs: readonly ExtraCost[]): boolean {
  return costs.some((cost) => cost.mandatory === true);
}

/** The order after moving one item up or down one place; unchanged at either end or when unknown. */
export function moveInOrder(
  order: readonly string[],
  id: string,
  direction: "up" | "down",
): string[] {
  const next = [...order];
  const from = next.indexOf(id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}
