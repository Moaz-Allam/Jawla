import type { AnswerId, Answers, Stop } from "./answers";
import { DAY_PLAN, ON_THE_ROAD, OTHER, type TripOptions } from "./lists";
import { QUESTIONS } from "./questions";
import { plannedStops } from "./times";

// What one changed answer does to the others (spec 0031): a new destination takes the old places off
// the plan, a removed stop frees the meal served there. The form never keeps an answer that lost its
// meaning, so an agency is asked again instead of finding a contradiction at the end.

export function applyAnswer<Id extends AnswerId>(
  answers: Answers,
  id: Id,
  value: Answers[Id],
  options: TripOptions,
): Answers {
  let next: Answers = { ...answers, [id]: value };
  if (value === undefined) delete next[id];

  if (id === "destination") {
    const here = new Set(
      options.places.filter((place) => place.destination === next.destination).map((p) => p.code),
    );
    next = withStops(
      next,
      // Spec 0035: a place in the agency's own words is in whichever destination the trip goes to.
      (next.stops ?? []).filter(
        (stop) =>
          here.has(stop.place) ||
          (!options.offer && (stop.place === OTHER || stop.place === DAY_PLAN)),
      ),
      options,
    );
  }
  if (id === "stops") next = withStops(next, next.stops ?? [], options);
  if (id === "city" && next.meetingPoint) {
    const point = options.meetingPoints.find((item) => item.code === next.meetingPoint);
    if (point?.city !== next.city) delete next.meetingPoint;
  }
  // Spec 0035: a meeting point stays only while the trip still leaves from its city.
  if (id === "cities" && next.meetingPoints) {
    const cities: readonly string[] = next.cities ?? [];
    const kept = next.meetingPoints.filter((code) => {
      const city = options.meetingPoints.find((item) => item.code === code)?.city;
      return city !== undefined && cities.includes(city);
    });
    if (kept.length > 0) next.meetingPoints = kept;
    else delete next.meetingPoints;
  }
  // Spec 0040: so does a meeting point the agency named itself.
  if (id === "cities" && next.meetingOwn) {
    const cities: readonly string[] = next.cities ?? [];
    const kept = next.meetingOwn.filter((item) => cities.includes(item.city));
    if (kept.length > 0) next.meetingOwn = kept;
    else delete next.meetingOwn;
  }
  if (id === "length") {
    const overnight = next.length === "overnight";
    if (next.stops) {
      next.stops = next.stops.map(({ day, ...stop }) =>
        overnight && day !== undefined ? { ...stop, day } : stop,
      );
    }
    if (next.meals) {
      next.meals = next.meals.map(({ at, times, ...meal }) => ({
        ...meal,
        ...(overnight ? (times ? { times } : {}) : at ? { at } : {}),
      }));
    }
  }
  return keepWays(answers, next);
}

/** The way to a stop belongs to the two places it joins: once another stop comes before, ask again. */
function keepWays(before: Answers, after: Answers): Answers {
  if (!after.stops || after.stops === before.stops) return after;
  const ways = (answers: Answers) =>
    plannedStops(answers).map(({ stop, index, first }, at, all) => ({
      index,
      way: first ? null : `${all[at - 1]?.stop.place}>${stop.place}`,
    }));
  const known = new Set(ways(before).map((item) => item.way));
  const lost = new Set(
    ways(after)
      .filter((item) => item.way === null || !known.has(item.way))
      .map((item) => item.index),
  );
  return {
    ...after,
    stops: after.stops.map((stop, index) => {
      if (stop.travel === undefined || !lost.has(index)) return stop;
      const next = { ...stop };
      delete next.travel;
      return next;
    }),
  };
}

/**
 * The new plan: one main place while there are stops (spec 0035: on an offer; a public trip's first
 * place leads), and no meal at a place that left.
 */
function withStops(answers: Answers, stops: Stop[], options: TripOptions): Answers {
  if (stops.length === 0) {
    const rest = { ...answers };
    delete rest.stops;
    return clearMeals(rest, []);
  }
  const main = Math.max(
    stops.findIndex((stop) => stop.main),
    0,
  );
  const marked = options.offer ? withMain(stops, main) : stops.map(withoutMain);
  return clearMeals({ ...answers, stops: marked }, marked);
}

function withoutMain(stop: Stop): Stop {
  const next = { ...stop };
  delete next.main;
  return next;
}

/** The trip is mainly about one place: this stop. */
export function withMain(stops: Stop[], main: number): Stop[] {
  return stops.map((stop, index) => {
    const next = { ...stop };
    delete next.main;
    return index === main ? { ...next, main: true } : next;
  });
}

function clearMeals(answers: Answers, stops: Stop[]): Answers {
  if (!answers.meals) return answers;
  return {
    ...answers,
    meals: answers.meals.map(({ at, ...meal }) =>
      at && (at === ON_THE_ROAD || stops.some((stop) => stop.place === at))
        ? { ...meal, at }
        : meal,
    ),
  };
}

/** The same answers, whatever order the database gave the keys back in. */
export function sameAnswers(a: Answers | null, b: Answers | null): boolean {
  return stable(a) === stable(b);
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([x], [y]) => (x < y ? -1 : 1)))
      : item,
  );
}

/** Ticks or unticks one value; an answer like "Nobody: everyone can join" stands alone. */
export function toggled(id: AnswerId, list: readonly string[], value: string): string[] {
  if (list.includes(value)) return list.filter((item) => item !== value);
  const alone = QUESTIONS.find((question) => question.id === id)?.alone;
  if (value === alone) return [value];
  return [...list.filter((item) => item !== alone), value];
}

// ------------------------------------------------------------------------------ the plan by days
// Spec 0039 (owner 2026-12-31): an overnight trip's plan is its days, each with its places in order.
// The stops keep their `day`; the list is kept in the order the plan reads (`plannedStops`).

/** The stops in the order the plan reads: by day, then as listed. */
function inPlanOrder(stops: readonly Stop[], overnight: boolean): Stop[] {
  return overnight
    ? stops
        .map((stop, index) => ({ stop, index }))
        .sort((a, b) => (a.stop.day ?? 1) - (b.stop.day ?? 1) || a.index - b.index)
        .map(({ stop }) => stop)
    : [...stops];
}

/** A new stop at the end of its day. */
export function addStop(
  stops: readonly Stop[],
  stop: Stop,
  overnight: boolean,
  day: number,
): Stop[] {
  return inPlanOrder([...stops, overnight ? { ...stop, day } : stop], overnight);
}

/**
 * One stop up or down the plan. Past the first or last place of its day it moves to the day before or
 * after, at its end or start; it never leaves the trip's days.
 */
export function moveStop(
  stops: readonly Stop[],
  index: number,
  by: -1 | 1,
  overnight: boolean,
  lastDay: number,
): Stop[] {
  const order = inPlanOrder(stops, overnight);
  const mine = stops[index];
  if (!mine) return order;
  const at = order.indexOf(mine);
  if (!overnight) {
    const to = at + by;
    if (to < 0 || to >= order.length) return order;
    [order[at], order[to]] = [order[to]!, order[at]!];
    return order;
  }
  const day = mine.day ?? 1;
  const next = order[at + by];
  if (next && (next.day ?? 1) === day) {
    [order[at], order[at + by]] = [next, mine];
    return order;
  }
  const to = day + by;
  if (to < 1 || to > lastDay) return order;
  order.splice(at, 1);
  const moved = { ...mine, day: to };
  // Up: the last place of the day before; down: the first of the day after.
  return inPlanOrder(by < 0 ? [...order, moved] : [moved, ...order], overnight);
}

/** Whether a stop can move up or down the plan at all. */
export function canMoveStop(
  stops: readonly Stop[],
  index: number,
  by: -1 | 1,
  overnight: boolean,
  lastDay: number,
): boolean {
  const order = inPlanOrder(stops, overnight);
  const mine = stops[index];
  if (!mine) return false;
  const at = order.indexOf(mine);
  if (!overnight) return at + by >= 0 && at + by < order.length;
  const day = mine.day ?? 1;
  const next = order[at + by];
  return (next !== undefined && (next.day ?? 1) === day) || (day + by >= 1 && day + by <= lastDay);
}

/** One of a stop's activities up or down its list. */
export function moveItem<T>(items: readonly T[], index: number, by: -1 | 1): T[] {
  const order = [...items];
  const to = index + by;
  if (index < 0 || index >= order.length || to < 0 || to >= order.length) return order;
  [order[index], order[to]] = [order[to]!, order[index]!];
  return order;
}
