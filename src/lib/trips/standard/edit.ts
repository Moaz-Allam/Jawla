import type { AnswerId, Answers, Stop } from "./answers";
import { ON_THE_ROAD, type TripOptions } from "./lists";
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
      (next.stops ?? []).filter((stop) => here.has(stop.place)),
    );
  }
  if (id === "stops") next = withStops(next, next.stops ?? []);
  if (id === "city" && next.meetingPoint) {
    const point = options.meetingPoints.find((item) => item.code === next.meetingPoint);
    if (point?.city !== next.city) delete next.meetingPoint;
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

/** The new plan: one main place while there are stops, and no meal at a place that left. */
function withStops(answers: Answers, stops: Stop[]): Answers {
  if (stops.length === 0) {
    const rest = { ...answers };
    delete rest.stops;
    return clearMeals(rest, []);
  }
  const main = Math.max(
    stops.findIndex((stop) => stop.main),
    0,
  );
  const marked = withMain(stops, main);
  return clearMeals({ ...answers, stops: marked }, marked);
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
