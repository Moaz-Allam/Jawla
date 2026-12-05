import type { ListingLink } from "@/lib/discovery/params";
import { listingIndexable } from "@/lib/discovery/seo";
import type { AgencyListState } from "./params";

// The agency profile's search engine decisions and media choices (spec 0006 AC-9, AC-12).

export type AgencyMediaItem = {
  id: string;
  kind: "photo" | "video";
  storagePath: string;
  posterPath: string | null;
  width: number;
  height: number;
  caption: string | null;
};

/** AC-12: the description's length: the first 150 characters of About, cut at a word boundary. */
export const DESCRIPTION_MAX = 150;

/**
 * AC-12: the first `max` characters of About (whitespace collapsed), cut back to the last whole word,
 * with no ellipsis; null when there is no About (the page then uses its fixed sentence).
 */
export function descriptionFromAbout(
  about: string | null,
  max: number = DESCRIPTION_MAX,
): string | null {
  if (!about) return null;
  const text = about.replace(/\s+/g, " ").trim();
  if (text === "") return null;
  const characters = Array.from(text);
  if (characters.length <= max) return text;
  const head = characters.slice(0, max).join("");
  // The cut lands on a word end when the next character is a space.
  if (characters[max] === " ") return head.trimEnd();
  const lastSpace = head.lastIndexOf(" ");
  return lastSpace > 0 ? head.slice(0, lastSpace).trimEnd() : head;
}

/**
 * AC-12: Open Graph image: the first agency photo (with its size), else the logo (no size: a logo's
 * size is not stored), else none.
 */
export function agencyOgImage(
  media: readonly AgencyMediaItem[],
  logoPath: string | null,
): { path: string; width?: number; height?: number } | null {
  const photo = media.find((item) => item.kind === "photo");
  if (photo) return { path: photo.storagePath, width: photo.width, height: photo.height };
  return logoPath ? { path: logoPath } : null;
}

/** AC-12: a profile with a search, filter, or non default sort, or with no visible trip, is not indexed. */
export function profileIndexable(state: ListingLink, hasVisibleTrip: boolean): boolean {
  return listingIndexable(state, !hasVisibleTrip);
}

/**
 * AC-12: the agency list is indexed unless it carries a search or a filter (owner 2026-12-05);
 * later pages stay indexable.
 */
export function agencyListIndexable(
  state: Pick<AgencyListState, "q"> & Partial<Pick<AgencyListState, "dest" | "verified">>,
): boolean {
  return state.q === "" && (state.dest ?? null) === null && !state.verified;
}
