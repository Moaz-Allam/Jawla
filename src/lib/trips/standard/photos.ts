import { z } from "zod";
import { type Answers, placeKey, typedKey } from "./answers";
import { boxDay, OTHER, PHOTO_RULES, type PhotoBox, type RejectReason } from "./lists";
import { isDayPlan, photoBoxes, planDays } from "./questions";
import { hasVehicle } from "./times";

// What a trip's photos still lack (spec 0031). The form and the server ask the same function; the
// database has the last word (`private.trip_photos_missing`). A photo is approved for a plan, not for
// ever: it fills its box only while the plan still has everything it was checked against.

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
  /** What an admin checked it against, such as `place:blue_hole` (`trip_media.approved_for`). */
  approvedFor: string[];
  /** It belongs to the page that is live now. */
  onPage: boolean;
};

/** Activities a photo cannot show: standing still is not "the main activity". */
const NOT_SHOWN: readonly string[] = ["photo_stop", "free_time"];

/**
 * The parts of the plan a box's photo stands for (mirrored by `private.trip_photo_subject`; both are
 * tested on the same answers). Null is a video. Empty: these answers do not ask for the box.
 */
export function photoSubject(answers: Answers, slot: PhotoBox | null): string[] {
  const stops = answers.stops ?? [];
  // Spec 0040 (owner 2027-01-02): a plan of days has a cover of its destination and each day's photos.
  const day = boxDay(slot);
  if (day !== null) {
    return stops.every(isDayPlan) && day <= planDays(answers) ? [`day:${day}`] : [];
  }
  if (stops.every(isDayPlan) && slot === "cover") {
    return answers.destination ? [`destination:${answers.destination}`] : [];
  }
  // Spec 0035: only an offer (the answers with a date) still says which place the trip is mainly
  // about; a public trip's first place leads, even where an older draft still marks another one.
  const marked = answers.date === undefined ? undefined : stops.find((stop) => stop.main);
  const first = marked ?? stops[0];
  // A place the agency named itself stands for its name (`placeKey`), so renaming it asks for a new photo.
  const main = first ? placeKey(first) : undefined;
  const mine = stops.filter((stop) => placeKey(stop) === main);
  const here = answers.destination ? [`destination:${answers.destination}`] : [];
  const once = (items: string[]) => [...new Set(items)];
  switch (slot) {
    case "cover":
    case "place":
      return main ? [`place:${main}`] : [];
    case "activity":
      return once([
        ...(main ? [`place:${main}`] : []),
        ...mine
          .flatMap((stop) => stop.doing.map((item) => item.id))
          .filter((id) => !NOT_SHOWN.includes(id))
          .map((id) => `do:${id}`),
        // Spec 0035: the activities the agency typed there, by their words.
        ...mine.flatMap((stop) => (stop.typed ?? []).map((item) => `typed:${typedKey(item.text)}`)),
      ]);
    case "second_place":
      return once(
        stops.filter((stop) => placeKey(stop) !== main).map((stop) => `place:${placeKey(stop)}`),
      );
    case "vehicle":
      return hasVehicle(answers) ? [`vehicle:${answers.vehicle}`] : [];
    case "room":
      if (answers.length !== "overnight" || !answers.stay) return [];
      // Spec 0035: a stay the agency named itself stands for its name.
      return [
        answers.stay === OTHER
          ? `stay:other:${typedKey(answers.stayOther ?? "")}`
          : `stay:${answers.stay}`,
      ];
    case "food":
      return answers.meals?.some((meal) => meal.cost === "included") ? here : [];
    // The group, the extra photos, and the videos.
    default:
      return here;
  }
}

/** An approved photo of something the plan no longer has: the box needs a new one. */
export function isOutdated(answers: Answers, item: FormMedia): boolean {
  if (item.review !== "approved" || (item.kind === "photo" && item.slot === null)) return false;
  const subject = photoSubject(answers, item.slot);
  return item.approvedFor.length === 0 || !item.approvedFor.every((part) => subject.includes(part));
}

export type PhotoState = {
  /** Boxes with no photo, or only one that was sent back or checked for another plan. */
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
      photos.map((item) => item.slot).filter((slot) => slot !== "more" && boxDay(slot) === null),
    );
    // Spec 0040: every photo of a day counts, as every extra photo does.
    const extra = photos.filter((item) => item.slot === "more" || boxDay(item.slot) !== null);
    const days = new Set(extra.map((item) => item.slot));
    return {
      missing: boxes.filter((box) => !named.has(box) && !days.has(box)),
      count: named.size + extra.length,
    };
  };
  const all = shown((item) => item.review !== "rejected" && !isOutdated(answers, item));
  const passed = shown((item) => item.review === "approved" && !isOutdated(answers, item));
  return {
    missing: all.missing,
    count: all.count,
    complete: all.missing.length === 0 && all.count >= PHOTO_RULES.min,
    approved: passed.missing.length === 0 && passed.count >= PHOTO_RULES.min,
  };
}

/** Spec 0040: a day's photos in the form, in the order they were added. */
export function dayPhotos(media: readonly FormMedia[], box: PhotoBox): FormMedia[] {
  return media.filter((item) => item.kind === "photo" && item.slot === box);
}

/** The picture a named box shows in the form: the newest one, which may still wait or be sent back. */
export function boxPhoto(media: readonly FormMedia[], box: PhotoBox): FormMedia | null {
  return media.filter((item) => item.slot === box).at(-1) ?? null;
}

/**
 * One part of what a photo should show (`photoSubject`): a list code, or (spec 0035) the words the
 * agency typed for an activity, a place or a stay, as `typedKey` keeps them.
 */
export const subjectPart = z.union([
  z.string().regex(/^(place|do|vehicle|stay|destination|day):[a-z0-9_-]{1,60}$/),
  z.string().regex(/^(typed:|place:other:|stay:other:)[^\p{Cc}\p{Cf}]{1,80}$/u),
]);
