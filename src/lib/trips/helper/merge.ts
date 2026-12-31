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

// What a proposal does to the draft (spec 0038 AC-2, AC-6). Nothing here writes: the chat puts what
// only adds into the form with its own `set`, and asks about what would change a given answer.

export type Applied = { id: AnswerId; value: Answers[AnswerId] };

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
                if (foreignEgp !== undefined) return { ...next, samePrice: "no", foreignEgp };
                delete next.foreignEgp;
                // One price does not say who pays it: the form asks (rule 2).
                if (next.samePrice === "no") delete next.samePrice;
                return next;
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
/** Where on the plan the priced activity is. */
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
  /**
   * A price whose activity does not say yet whether it is optional or who pays it. A saved price with
   * neither is read as one from before spec 0035, so it waits for one of the two answers.
   */
  | "later"
  /** The draft says it already. */
  | "same"
  /** Only adds: everything the agency gave stays as it is. */
  | "new"
  /** Changes something the agency already gave: both are shown, and the agency picks. */
  | "change";

export function standingOf(proposal: Proposal, answers: Answers, options: TripOptions): Standing {
  const next = applied(proposal, answers, options);
  if (!next) return "none";
  const after = applyAnswer(answers, next.id, next.value as never, options);
  if (sameAnswers(after, answers)) return "same";
  if (proposal.kind === "activityPrice" && proposal.foreignEgp === undefined) {
    const { stop, activity } = priceTarget(proposal, answers)!;
    const item = answers.stops![stop]!.typed![activity]!;
    if (item.cost !== "included" && !item.optional && !item.samePrice) return "later";
  }
  return keepsAll(answers, after) ? "new" : "change";
}

/** Every answer in `before` still stands in `after`, word for word; more may have come. */
function keepsAll(before: unknown, after: unknown): boolean {
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return false;
    return before.every((item, index) =>
      typeof item === "object" ? keepsAll(item, after[index]) : after.includes(item),
    );
  }
  if (typeof before === "object" && before !== null) {
    if (typeof after !== "object" || after === null) return false;
    return Object.entries(before).every(
      ([key, item]) =>
        item === undefined || keepsAll(item, (after as Record<string, unknown>)[key]),
    );
  }
  return before === after;
}

/**
 * The agency takes the new answer. An activity that was in the price gets its cost first, and the price
 * waits (`later`) until the form knows who chooses it or who pays it.
 */
export function taken(
  proposal: Proposal,
  answers: Answers,
  options: TripOptions,
): { change: Applied; later: boolean } | null {
  const change = applied(proposal, answers, options);
  if (!change || proposal.kind !== "activityPrice") return change && { change, later: false };
  const { stop, activity } = priceTarget(proposal, answers)!;
  const stops = change.value as Stop[];
  const item = stops[stop]!.typed![activity]!;
  if (item.optional || item.samePrice) return { change, later: false };
  const bare: Typed = { ...item };
  delete bare.egp;
  const value = stops.map((other, index) =>
    index === stop
      ? { ...other, typed: other.typed!.map((it, at) => (at === activity ? bare : it)) }
      : other,
  );
  return { change: { id: "stops", value }, later: true };
}

export type Filled = {
  /** The draft with everything in it that only adds. */
  answers: Answers;
  /** Those, each with the answers as they were right after it. */
  done: { proposal: Proposal; change: Applied; after: Answers }[];
  /** Would change a given answer, or waits for another one: the chat keeps them. */
  waiting: Proposal[];
  /** Nothing they apply to (a meeting point in a city the trip does not leave from). */
  unfit: Proposal[];
};

/** Puts what was read into the draft (AC-2). The order counts: a price follows its activity. */
export function fill(
  proposals: readonly Proposal[],
  answers: Answers,
  options: TripOptions,
): Filled {
  const filled: Filled = { answers, done: [], waiting: [], unfit: [] };
  for (const proposal of proposals) {
    const standing = standingOf(proposal, filled.answers, options);
    if (standing === "none") filled.unfit.push(proposal);
    if (standing === "change" || standing === "later") filled.waiting.push(proposal);
    if (standing !== "new") continue;
    const change = applied(proposal, filled.answers, options)!;
    filled.answers = applyAnswer(filled.answers, change.id, change.value as never, options);
    filled.done.push({ proposal, change, after: filled.answers });
  }
  return filled;
}

/** A later text speaks for the same thing: its proposal takes the older one's place. */
export function joined(before: readonly Proposal[], later: readonly Proposal[]): Proposal[] {
  const keys = new Set(later.map((proposal) => proposal.key));
  return [...before.filter((proposal) => !keys.has(proposal.key)), ...later];
}
