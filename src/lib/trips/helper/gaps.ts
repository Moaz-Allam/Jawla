import type { Answers, Doing, Stop, Typed } from "@/lib/trips/standard/answers";
import { OTHER, type PriceCurrency, type TripOptions } from "@/lib/trips/standard/lists";

// The plan is one large question in the form. The chat asks what it still lacks one thing at a time
// (spec 0038 AC-4): may travelers choose this activity, who pays its price. Spec 0039: no longer how
// long it stays at a place, and whether travelers choose an activity comes first.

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
    for (const list of ["doing", "typed"] as const) {
      for (const [item, { cost, optional, samePrice, egp, foreignEgp }] of (
        stop[list] ?? []
      ).entries()) {
        const here = { stop: at, list, item };
        // One in the trip price from before is one every traveler has.
        if (optional === undefined && cost !== "included") gaps.push({ ...here, is: "optional" });
        // One that travelers choose is always paid for, so only one every traveler has asks it.
        if (cost === undefined && optional !== "yes") gaps.push({ ...here, is: "cost" });
        if (cost !== "extra") continue;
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

/** Spec 0039: a price typed with its currency. */
export type GapPrice = { value: number; currency: PriceCurrency };

/** The plan with this one thing answered. */
export function withGap(answers: Answers, gap: Gap, answer: string | number | GapPrice): Stop[] {
  const value = typeof answer === "object" ? answer.value : answer;
  return (answers.stops ?? []).map((stop, at): Stop => {
    if (at !== gap.stop) return stop;
    if (!("list" in gap)) return { ...stop, [gap.is]: value };
    const put = <T extends Item>(items: readonly T[]): T[] =>
      items.map((item, index) => {
        if (index !== gap.item) return item;
        const next: T = { ...item, [gap.is]: value };
        // One price was read, and it is not everyone's: whose it is was not said, so both are asked.
        if (gap.is === "samePrice" && value === "no") delete next.egp;
        // Spec 0039: one that travelers choose is paid for.
        if (gap.is === "optional" && value === "yes") next.cost = "extra";
        // Spec 0039: a price keeps its currency; pounds are the answer left empty.
        if (typeof answer === "object" && (gap.is === "egp" || gap.is === "foreignEgp")) {
          const field = gap.is === "egp" ? "currency" : "foreignCurrency";
          if (answer.currency === "EGP") delete next[field];
          else next[field] = answer.currency;
        }
        return next;
      });
    return gap.list === "doing"
      ? { ...stop, doing: put(stop.doing) }
      : { ...stop, typed: put(stop.typed ?? []) };
  });
}
