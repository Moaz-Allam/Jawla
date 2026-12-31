import {
  type AnswerId,
  type Answers,
  placeKey,
  type Stop,
  type Typed,
  typedKey,
} from "@/lib/trips/standard/answers";
import { applyAnswer, sameAnswers } from "@/lib/trips/standard/edit";
import { LIMITS, type TripOptions } from "@/lib/trips/standard/lists";
import { QUESTIONS } from "@/lib/trips/standard/questions";
import type { Proposal } from "./types";

// What a proposal does to the draft (spec 0038 AC-2, AC-6). Nothing here writes: the chat shows the
// result first, and an accepted one goes through the form's own `set`.

export type Applied = { id: AnswerId; value: Answers[AnswerId] };

/** The question a proposal belongs to. */
export function questionOf(proposal: Proposal): AnswerId {
  if (proposal.kind === "answer") return proposal.id;
  return proposal.kind === "meal" ? "meals" : "stops";
}

/** Follow ups, with the answers that decide whether they are asked. */
const DECIDED_BY: Partial<Record<AnswerId, readonly AnswerId[]>> = {
  nights: ["length"],
  stay: ["length"],
  stayOther: ["length", "stay"],
  meetingPoints: ["join"],
  ac: ["vehicle"],
  driveMinutes: ["vehicle"],
  children: ["minAge"],
  childPrice: ["minAge", "children"],
  childMaxAge: ["minAge", "children"],
};

/** The form will not ask this: the answers it hangs on are given, and say so. */
function isPointless(id: AnswerId, answers: Answers, options: TripOptions): boolean {
  const deciders = DECIDED_BY[id];
  const question = QUESTIONS.find((item) => item.id === id);
  if (!deciders || !question?.when || question.when(answers, options)) return false;
  // One "no" is enough: with the rest answered in its favor it would still not be asked.
  const wanted: Answers = {
    length: "overnight",
    stay: "other",
    join: "meeting",
    vehicle: "bus",
    minAge: 0,
    children: "less",
  };
  return deciders.some(
    (decider) =>
      answers[decider] !== undefined &&
      !question.when!({ ...wanted, [decider]: answers[decider] }, options),
  );
}

/** The stop on the plan a proposal speaks of: the same place, on the same day when both say one. */
export const stopAt = (stops: readonly Stop[], stop: Stop): number =>
  stops.findIndex(
    (item) =>
      placeKey(item) === placeKey(stop) &&
      (item.day === undefined || stop.day === undefined || item.day === stop.day),
  );

function mergedStop(before: Stop, said: Stop): Stop {
  const typed: Typed[] = [...(before.typed ?? [])];
  for (const item of said.typed ?? []) {
    const at = typed.findIndex((other) => typedKey(other.text) === typedKey(item.text));
    if (at >= 0) {
      const next: Typed = { ...typed[at], ...item, text: typed[at]!.text };
      if (next.cost !== "extra") {
        // Its old price would come back unseen if a later text said "extra" again.
        delete next.optional;
        delete next.samePrice;
        delete next.egp;
        delete next.foreignEgp;
      }
      typed[at] = next;
    } else if (typed.length < LIMITS.typed) typed.push(item);
  }
  return {
    ...before,
    ...(said.day === undefined ? {} : { day: said.day }),
    ...(said.minutes === undefined ? {} : { minutes: said.minutes }),
    ...(typed.length > 0 ? { typed } : {}),
  };
}

/** The answer as it would be with this proposal, or null while there is nothing it can apply to. */
export function applied(
  proposal: Proposal,
  answers: Answers,
  options: TripOptions,
): Applied | null {
  if (proposal.kind === "stop") {
    // The trip may have gone to another destination since the text was read.
    const place = options.places.find((item) => item.code === proposal.stop.place);
    if (place && place.destination !== answers.destination) return null;
    const stops = answers.stops ?? [];
    const at = stopAt(stops, proposal.stop);
    if (at < 0) {
      return stops.length < LIMITS.stops ? { id: "stops", value: [...stops, proposal.stop] } : null;
    }
    return {
      id: "stops",
      value: stops.map((stop, index) => (index === at ? mergedStop(stop, proposal.stop) : stop)),
    };
  }
  if (proposal.kind === "activityPrice") {
    const target = priceTarget(proposal, answers);
    if (!target) return null;
    const { egp, foreignEgp } = proposal;
    return {
      id: "stops",
      value: (answers.stops ?? []).map((stop, index): Stop =>
        index !== target.stop
          ? stop
          : {
              ...stop,
              typed: (stop.typed ?? []).map((item, at) => {
                if (at !== target.activity) return item;
                const next: Typed = { ...item, cost: "extra", egp };
                delete next.foreignEgp;
                // One price: the chat asks in so many words whether everyone pays it.
                return foreignEgp === undefined
                  ? { ...next, samePrice: "yes" }
                  : { ...next, samePrice: "no", foreignEgp };
              }),
            },
      ),
    };
  }
  if (proposal.kind === "meal") {
    const meals = answers.meals ?? [];
    const { meal } = proposal;
    const before = meals.find((item) => item.id === meal.id);
    const next = before?.cost === meal.cost ? { ...before, ...meal } : meal;
    return {
      id: "meals",
      value: before ? meals.map((item) => (item.id === meal.id ? next : item)) : [...meals, next],
    };
  }

  const { id } = proposal;
  if (isPointless(id, answers, options)) return null;
  const said = proposal.given[id];
  if (id === "meetingPoints") {
    const cityOf = (code: string) =>
      options.meetingPoints.find((point) => point.code === code)?.city as string;
    const cities: readonly string[] = answers.cities ?? [];
    // A point waits until its city is one the trip leaves from.
    const codes = ((said ?? []) as string[]).filter((code) => cities.includes(cityOf(code)));
    if (codes.length === 0) return null;
    const replaced = codes.map(cityOf);
    const kept = (answers.meetingPoints ?? []).filter((code) => !replaced.includes(cityOf(code)));
    const all = [...kept, ...codes];
    return {
      id,
      value: cities.flatMap((city) => all.filter((code) => cityOf(code) === city)),
    };
  }
  if (Array.isArray(said)) {
    // A text that names more adds to a list; it never takes away what was ticked.
    const alone = QUESTIONS.find((question) => question.id === id)?.alone;
    const before = ((answers[id] as string[] | undefined) ?? []).filter((code) => code !== alone);
    return {
      id,
      value: [...new Set([...before, ...(said as string[])])] as unknown as Answers[AnswerId],
    };
  }
  return { id, value: said };
}

type PriceProposal = Extract<Proposal, { kind: "activityPrice" }>;
/** Where on the plan the priced activity is, once the agency confirmed it. */
export function priceTarget(
  proposal: PriceProposal,
  answers: Answers,
): { stop: number; activity: number } | null {
  for (const [stop, item] of (answers.stops ?? []).entries()) {
    if (placeKey(item) !== proposal.place) continue;
    const activity = (item.typed ?? []).findIndex(
      (typed) => typedKey(typed.text) === typedKey(proposal.activity),
    );
    if (activity >= 0) return { stop, activity };
  }
  return null;
}

export type Standing =
  /** Nothing to apply it to: its stop, its city, or the question it hangs on is not there. */
  | "none"
  /** The draft says it already. */
  | "same"
  /** Fills something empty. */
  | "new"
  /** Changes something the agency already gave: both are shown, and the agency picks. */
  | "change";

export function standingOf(proposal: Proposal, answers: Answers, options: TripOptions): Standing {
  const next = applied(proposal, answers, options);
  if (!next) return "none";
  const { id, value } = next;
  if (sameAnswers({ [id]: value } as Answers, { [id]: answers[id] } as Answers)) return "same";
  switch (proposal.kind) {
    case "answer":
      return answers[id] === undefined ? "new" : "change";
    case "stop":
      return stopAt(answers.stops ?? [], proposal.stop) < 0 ? "new" : "change";
    case "meal":
      return answers.meals?.some((meal) => meal.id === proposal.meal.id) ? "change" : "new";
    case "activityPrice": {
      const target = priceTarget(proposal, answers)!;
      const before = answers.stops?.[target.stop]?.typed?.[target.activity];
      return before?.egp === undefined && before?.cost !== "included" ? "new" : "change";
    }
  }
}

/**
 * What a reading leads to when each of its answers is accepted in turn: how many will be shown, and
 * which do not fit the draft (a meeting point in a city the trip does not leave from).
 */
export function outlook(
  proposals: readonly Proposal[],
  answers: Answers,
  options: TripOptions,
): { shown: number; unfit: Proposal[] } {
  let now = answers;
  let shown = 0;
  const unfit: Proposal[] = [];
  for (const proposal of proposals) {
    const standing = standingOf(proposal, now, options);
    if (standing === "none") unfit.push(proposal);
    if (standing !== "new" && standing !== "change") continue;
    shown += 1;
    const { id, value } = applied(proposal, now, options)!;
    now = applyAnswer(now, id, value as never, options);
  }
  return { shown, unfit };
}

/** A later text speaks for the same thing: its proposal takes the older one's place. */
export function joined(before: readonly Proposal[], later: readonly Proposal[]): Proposal[] {
  const keys = new Set(later.map((proposal) => proposal.key));
  return [...before.filter((proposal) => !keys.has(proposal.key)), ...later];
}
