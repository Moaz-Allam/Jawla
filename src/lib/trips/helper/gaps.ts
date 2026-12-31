import type { Answers, Doing, Stop, Typed } from "@/lib/trips/standard/answers";
import { OTHER, type TripOptions } from "@/lib/trips/standard/lists";

// The plan is one large question in the form. The chat asks what it still lacks one thing at a time
// (spec 0038 AC-4): how long at this place, may travelers choose this activity, who pays its price.

type Item = Doing | Typed;
export type Gap = { stop: number } & (
  | { is: "day" | "minutes" }
  | {
      is: "cost" | "optional" | "samePrice" | "egp" | "foreignEgp";
      list: "doing" | "typed";
      item: number;
    }
);

export const gapKey = (gap: Gap): string =>
  "list" in gap
    ? `stops:${gap.stop}:${gap.list}:${gap.item}:${gap.is}`
    : `stops:${gap.stop}:${gap.is}`;

/** Needs the plan's own card: no stop yet, a place without a name, or one where nothing happens. */
export function needsWholePlan(answers: Answers): boolean {
  const stops = answers.stops ?? [];
  return (
    stops.length === 0 ||
    stops.some(
      (stop) =>
        (stop.place === OTHER && stop.placeName === undefined) ||
        stop.doing.length + (stop.typed ?? []).length === 0,
    )
  );
}

/** What a public trip's plan still lacks, stop by stop, in the order the form asks it. */
export function planGaps(answers: Answers, options: TripOptions): Gap[] {
  if (options.offer) return [];
  return (answers.stops ?? []).flatMap((stop, at): Gap[] => {
    const gaps: Gap[] = [];
    if (answers.length === "overnight" && stop.day === undefined)
      gaps.push({ stop: at, is: "day" });
    if (stop.minutes === undefined) gaps.push({ stop: at, is: "minutes" });
    for (const list of ["doing", "typed"] as const) {
      for (const [item, { cost, optional, samePrice, egp, foreignEgp }] of (
        stop[list] ?? []
      ).entries()) {
        const here = { stop: at, list, item };
        if (cost === undefined) gaps.push({ ...here, is: "cost" });
        if (cost !== "extra") continue;
        if (optional === undefined) gaps.push({ ...here, is: "optional" });
        if (samePrice === undefined) gaps.push({ ...here, is: "samePrice" });
        // Who pays it decides how many prices there are, so that is asked first.
        else if (egp === undefined) gaps.push({ ...here, is: "egp" });
        else if (samePrice === "no" && foreignEgp === undefined) {
          gaps.push({ ...here, is: "foreignEgp" });
        }
      }
    }
    return gaps;
  });
}

export function gapItem(answers: Answers, gap: Gap): Item | undefined {
  return "list" in gap ? answers.stops?.[gap.stop]?.[gap.list]?.[gap.item] : undefined;
}

/** The plan with this one thing answered. */
export function withGap(answers: Answers, gap: Gap, value: string | number): Stop[] {
  return (answers.stops ?? []).map((stop, at): Stop => {
    if (at !== gap.stop) return stop;
    if (!("list" in gap)) return { ...stop, [gap.is]: value };
    const put = <T extends Item>(items: readonly T[]): T[] =>
      items.map((item, index) => {
        if (index !== gap.item) return item;
        const next: T = { ...item, [gap.is]: value };
        // One price was read, and it is not everyone's: whose it is was not said, so both are asked.
        if (gap.is === "samePrice" && value === "no") delete next.egp;
        return next;
      });
    return gap.list === "doing"
      ? { ...stop, doing: put(stop.doing) }
      : { ...stop, typed: put(stop.typed ?? []) };
  });
}
