import type { Answers } from "./answers";
import { PHOTO_RULES, type PhotoBox, type RejectReason } from "./lists";
import { photoBoxes } from "./questions";

// What a trip's photos still lack (spec 0031). The form and the server ask the same function; the
// database has the last word (`private.trip_photos_missing`).

export type FormMedia = {
  id: string;
  kind: "photo" | "video";
  slot: PhotoBox | null;
  review: "pending" | "approved" | "rejected";
  rejectReason: RejectReason | null;
  path: string;
  posterPath: string | null;
  width: number;
  height: number;
};

export type PhotoState = {
  /** Boxes with no photo, or only one that was sent back. */
  missing: PhotoBox[];
  /** Pictures the page will have: one per named box, and every extra one. */
  count: number;
  /** Every needed picture is there; an admin may still have to look at some. */
  complete: boolean;
  /** Every needed picture is approved, so the trip can go live now. */
  approved: boolean;
};

export function photoState(answers: Answers, media: readonly FormMedia[]): PhotoState {
  const boxes = photoBoxes(answers);
  const shown = (accepted: (item: FormMedia) => boolean) => {
    const photos = media.filter((item) => item.kind === "photo" && item.slot && accepted(item));
    const named = new Set<PhotoBox | null>(
      photos.map((item) => item.slot).filter((slot) => slot !== "more"),
    );
    const extra = photos.filter((item) => item.slot === "more").length;
    return { missing: boxes.filter((box) => !named.has(box)), count: named.size + extra };
  };
  const all = shown((item) => item.review !== "rejected");
  const passed = shown((item) => item.review === "approved");
  return {
    missing: all.missing,
    count: all.count,
    complete: all.missing.length === 0 && all.count >= PHOTO_RULES.min,
    approved: passed.missing.length === 0 && passed.count >= PHOTO_RULES.min,
  };
}

/** The picture a named box shows in the form: the newest one, which may still wait or be sent back. */
export function boxPhoto(media: readonly FormMedia[], box: PhotoBox): FormMedia | null {
  return media.filter((item) => item.slot === box).at(-1) ?? null;
}
