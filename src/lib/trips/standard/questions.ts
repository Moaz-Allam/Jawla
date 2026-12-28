import type { AnswerId, Answers, Stop } from "./answers";
import {
  BRING_ALWAYS,
  LIMITS,
  MEALS,
  ON_THE_ROAD,
  type ActivityOption,
  type PhotoBox,
  type TripOptions,
} from "./lists";
import {
  dayLoads,
  firstDayEnds,
  happensThen,
  hasVehicle,
  plannedStops,
  timedStops,
  toClock,
} from "./times";

// The questions of the standard trip form (spec 0031): their order, which answer makes a follow up
// appear, and when an answer is complete. The words are in `messages/trip-form.<locale>.json` under
// `questions`. The server uses the same functions before it writes a page, so the form can never
// accept what the server refuses.

export const CHAPTERS = [
  "basics",
  "group",
  "fit",
  "plan",
  "travel",
  "included",
  "prepare",
  "price",
  "photos",
] as const;
export type Chapter = (typeof CHAPTERS)[number];

export type QuestionKind =
  "pick" | "several" | "number" | "duration" | "time" | "stops" | "meals" | "gearPrices";
export type Question = {
  id: AnswerId;
  chapter: Chapter;
  kind: QuestionKind;
  /** Makes a follow up: asked only when an earlier answer needs it. */
  when?: (answers: Answers, options: TripOptions) => boolean;
  /** An answer that stands alone ("Suitable for everyone"). */
  alone?: string;
};

const CHILD_AGE = 12;
/** From this youngest age on, a family with children cannot come. */
const GROWN_UP_AGE = 18;

export const QUESTIONS: readonly Question[] = [
  { id: "destination", chapter: "basics", kind: "pick" },
  { id: "city", chapter: "basics", kind: "pick" },
  { id: "length", chapter: "basics", kind: "pick" },
  { id: "nights", chapter: "basics", kind: "number", when: (a) => a.length === "overnight" },
  { id: "stay", chapter: "basics", kind: "pick", when: (a) => a.length === "overnight" },
  { id: "start", chapter: "basics", kind: "time" },
  { id: "end", chapter: "basics", kind: "time" },

  { id: "groupMax", chapter: "group", kind: "number" },
  { id: "groupMin", chapter: "group", kind: "number" },

  { id: "languages", chapter: "fit", kind: "several" },
  { id: "minAge", chapter: "fit", kind: "number" },
  { id: "effort", chapter: "fit", kind: "pick" },
  { id: "audience", chapter: "fit", kind: "several" },
  { id: "notSuitable", chapter: "fit", kind: "several", alone: "everyone" },

  { id: "stops", chapter: "plan", kind: "stops" },
  { id: "shopping", chapter: "plan", kind: "pick" },

  { id: "join", chapter: "travel", kind: "pick" },
  { id: "meetingPoint", chapter: "travel", kind: "pick", when: (a) => a.join === "meeting" },
  { id: "vehicle", chapter: "travel", kind: "pick" },
  { id: "ac", chapter: "travel", kind: "pick", when: hasVehicle },
  { id: "driveMinutes", chapter: "travel", kind: "duration", when: hasVehicle },

  { id: "meals", chapter: "included", kind: "meals" },
  { id: "drinks", chapter: "included", kind: "pick" },
  { id: "gear", chapter: "included", kind: "pick", when: (a, o) => gearNeeded(a, o).length > 0 },
  {
    id: "gearPrices",
    chapter: "included",
    kind: "gearPrices",
    when: (a, o) => a.gear === "extra" && gearNeeded(a, o).length > 0,
  },
  { id: "photography", chapter: "included", kind: "pick" },

  { id: "bring", chapter: "prepare", kind: "several" },
  { id: "notAllowed", chapter: "prepare", kind: "several", alone: "nothing" },

  { id: "price", chapter: "price", kind: "number" },
  { id: "children", chapter: "price", kind: "pick", when: takesChildren },
  {
    id: "childPrice",
    chapter: "price",
    kind: "number",
    when: (a) => takesChildren(a) && a.children === "less",
  },
  {
    id: "childMaxAge",
    chapter: "price",
    kind: "number",
    when: (a) => takesChildren(a) && a.children === "less",
  },
];

function takesChildren(answers: Answers): boolean {
  return answers.minAge !== undefined && answers.minAge < CHILD_AGE;
}

const activityOf = (options: TripOptions, id: string) =>
  options.activities.find((activity) => activity.code === id);

/** Activities in the price that need equipment, each once; two with the same equipment share it. */
export function gearNeeded(answers: Answers, options: TripOptions): ActivityOption[] {
  const ids = (answers.stops ?? []).flatMap((stop) =>
    stop.doing.filter((item) => item.cost === "included").map((item) => item.id),
  );
  return [...new Set(ids)]
    .map((id) => activityOf(options, id))
    .filter((activity): activity is ActivityOption => Boolean(activity?.gear))
    .filter((activity, index, all) => all.findIndex((x) => x.gear === activity.gear) === index);
}

/** What renting this activity's equipment costs, once the agency said it. */
export function gearPrice(answers: Answers, activity: string): number | undefined {
  return answers.gearPrices?.find((item) => item.id === activity)?.egp;
}

/** Costs a traveler pays on the day: entry tickets, extras, and rented equipment. */
export function paidLines(answers: Answers, options: TripOptions): number {
  const stops = answers.stops ?? [];
  const tickets = stops.filter((stop) => stop.ticket === "extra").length;
  const extras = stops.flatMap((stop) => stop.doing).filter((item) => item.cost === "extra").length;
  const gear = answers.gear === "extra" ? gearNeeded(answers, options).length : 0;
  return tickets + extras + gear;
}

/** What the plan says travelers need. The form ticks it first; the agency corrects it. */
export function suggestedBring(
  answers: Answers,
  options: TripOptions,
): NonNullable<Answers["bring"]> {
  return [
    ...new Set([...BRING_ALWAYS, "comfy", "hat", "sunscreen", ...neededBring(answers, options)]),
  ] as NonNullable<Answers["bring"]>;
}

/** Only what comes from the plan itself: swimwear for a swim, cash for what is paid on the day. */
export function neededBring(answers: Answers, options: TripOptions): NonNullable<Answers["bring"]> {
  const doing = (answers.stops ?? []).flatMap((stop) => stop.doing);
  const fromPlan = doing.flatMap((item) => activityOf(options, item.id)?.bring ?? []);
  const cash = paidLines(answers, options) > 0 ? ["cash"] : [];
  return [...new Set([...fromPlan, ...cash])] as NonNullable<Answers["bring"]>;
}

export function askedQuestions(answers: Answers, options: TripOptions): Question[] {
  return QUESTIONS.filter((question) => !question.when || question.when(answers, options));
}

/**
 * The same answers without the ones nothing asks for any more, down to the details: a day trip loses
 * its nights and its stops' days, a free ticket loses its price. Two forms that say the same thing are
 * equal after this, so a page is "up to date" exactly when it is.
 */
export function withoutUnasked(answers: Answers, options: TripOptions): Answers {
  const asked = new Set<string>(askedQuestions(answers, options).map((question) => question.id));
  const kept = Object.fromEntries(
    Object.entries(answers).filter(([id, value]) => asked.has(id) && value !== undefined),
  ) as Answers;
  const overnight = answers.length === "overnight";
  if (kept.stops) {
    const first = new Set(
      plannedStops(answers)
        .filter((item) => item.first)
        .map((item) => item.index),
    );
    kept.stops = kept.stops.map((stop, index) => ({
      ...without(stop, {
        day: !overnight,
        travel: first.has(index),
        ticketEgp: stop.ticket !== "extra",
      }),
      doing: stop.doing.map((item) => without(item, { egp: item.cost !== "extra" })),
    }));
  }
  if (kept.meals) {
    kept.meals = kept.meals.map((meal) => {
      const out = meal.cost !== "included";
      return without(meal, { style: out, at: out || overnight, times: out || !overnight });
    });
  }
  if (kept.gearPrices) {
    const needed = new Set(gearNeeded(answers, options).map((activity) => activity.code));
    kept.gearPrices = kept.gearPrices.filter((item) => needed.has(item.id));
  }
  return kept;
}

/** A copy without the keys that are marked, or that hold nothing. */
function without<T extends object>(value: T, drop: Partial<Record<keyof T, boolean>>): T {
  return Object.fromEntries(
    Object.entries(value).filter(([key, item]) => item !== undefined && !drop[key as keyof T]),
  ) as T;
}

/**
 * The lists as one trip sees them: an item an admin switched off stays on offer where the live page
 * already uses it, and nowhere else.
 */
export function offered(options: TripOptions, live: Answers | null): TripOptions {
  const stops = live?.stops ?? [];
  const keep = <T extends { code: string; off?: boolean }>(items: T[], used: Set<unknown>): T[] =>
    items.map((item) => (item.off && used.has(item.code) ? { ...item, off: false } : item));
  return {
    ...options,
    places: keep(options.places, new Set(stops.map((stop) => stop.place))),
    activities: keep(
      options.activities,
      new Set(stops.flatMap((stop) => stop.doing.map((item) => item.id))),
    ),
    meetingPoints: keep(options.meetingPoints, new Set([live?.meetingPoint])),
  };
}

export type StopGap =
  "minutes" | "travel" | "day" | "ticket" | "ticketEgp" | "doing" | "cost" | "egp";

/** What a stop still lacks: the follow ups of one place on the plan. `first`: of its day. */
export function stopGaps(stop: Stop, answers: Answers, first: boolean): StopGap[] {
  const gaps: StopGap[] = [];
  if (answers.length === "overnight" && stop.day === undefined) gaps.push("day");
  if (!first && stop.travel === undefined) gaps.push("travel");
  if (stop.minutes === undefined) gaps.push("minutes");
  if (stop.ticket === undefined) gaps.push("ticket");
  if (stop.ticket === "extra" && stop.ticketEgp === undefined) gaps.push("ticketEgp");
  if (stop.doing.length === 0) gaps.push("doing");
  if (stop.doing.some((item) => item.cost === undefined)) gaps.push("cost");
  if (stop.doing.some((item) => item.cost === "extra" && item.egp === undefined)) gaps.push("egp");
  return gaps;
}

export function isAnswered(question: Question, answers: Answers, options: TripOptions): boolean {
  switch (question.kind) {
    case "stops": {
      const stops = plannedStops(answers);
      return (
        stops.length > 0 &&
        stops.every(({ stop, first }) => stopGaps(stop, answers, first).length === 0)
      );
    }
    case "gearPrices":
      return gearNeeded(answers, options).every(
        (activity) => gearPrice(answers, activity.code) !== undefined,
      );
    case "meals":
      return MEALS.every((id) => {
        const meal = answers.meals?.find((item) => item.id === id);
        if (!meal) return false;
        if (meal.cost !== "included") return true;
        return (
          meal.style !== undefined &&
          (answers.length === "overnight" ? meal.times !== undefined : meal.at !== undefined)
        );
      });
    case "several": {
      const value = answers[question.id] as readonly string[] | undefined;
      if (!value || value.length === 0) return false;
      if (question.id !== "bring") return true;
      return value.length >= LIMITS.bring && BRING_ALWAYS.every((id) => value.includes(id));
    }
    default:
      return answers[question.id] !== undefined;
  }
}

export function openQuestions(answers: Answers, options: TripOptions): Question[] {
  return askedQuestions(answers, options).filter(
    (question) => !isAnswered(question, answers, options),
  );
}

// ------------------------------------------------------------------------------ clashes

export type Clash = {
  /** A key of `clashes` in the form's messages. */
  id:
    | "timeTooLong"
    | "dayTooLong"
    | "sameTimes"
    | "wrongTimeOfDay"
    | "optionOff"
    | "pointOff"
    | "familiesAdultsOnly"
    | "dayWithoutStop"
    | "dayAfterTrip"
    | "mealTooOften"
    | "mealNotOnPlan"
    | "groupMinAboveMax"
    | "childAgeBelowMinimum"
    | "childPriceNotLower"
    | "placeTwice"
    | "placeElsewhere"
    | "activityElsewhere"
    | "freeActivityPriced"
    | "oneStopNeedsTwoActivities"
    | "nothingInPrice"
    | "hotelNeedsVehicle"
    | "tooManyPaidLines"
    | "meetingPointElsewhere"
    | "unknownDestination"
    | "standsAlone";
  /** Where the form sends the agency to fix it. */
  question: AnswerId;
  values?: {
    minutes?: number;
    total?: number;
    day?: number;
    max?: number;
    meal?: string;
    /** Codes of the lists. */
    place?: string;
    activity?: string;
    /** Clock times, HH:MM. */
    from?: string;
    until?: string;
    age?: number;
  };
};

/** Answers that contradict each other or the lists. A trip never goes live with one of these. */
export function clashes(answers: Answers, options: TripOptions): Clash[] {
  const found: Clash[] = [];
  const a = answers;
  const stops = a.stops ?? [];

  if (a.destination && !options.destinations.some((item) => item.slug === a.destination)) {
    found.push({ id: "unknownDestination", question: "destination" });
  }
  if (a.join === "meeting" && a.meetingPoint) {
    const point = options.meetingPoints.find((item) => item.code === a.meetingPoint);
    if (!point || point.city !== a.city) {
      found.push({ id: "meetingPointElsewhere", question: "meetingPoint" });
    } else if (point.off) {
      found.push({ id: "pointOff", question: "meetingPoint" });
    }
  }
  if (a.join === "hotel" && a.vehicle === "none") {
    found.push({ id: "hotelNeedsVehicle", question: "vehicle" });
  }

  const seen = new Set<string>();
  let elsewhere = false;
  let wrongActivity = false;
  let pricedFree = false;
  let off = false;
  for (const stop of stops) {
    const place = options.places.find((item) => item.code === stop.place);
    if (!place || place.destination !== a.destination) elsewhere = true;
    if (place?.off) off = true;
    const key = `${a.length === "overnight" ? (stop.day ?? 1) : 1}:${stop.place}`;
    if (seen.has(key)) found.push({ id: "placeTwice", question: "stops" });
    seen.add(key);
    for (const item of stop.doing) {
      const activity = activityOf(options, item.id);
      if (!activity || (place && !place.do.includes(item.id))) wrongActivity = true;
      if (activity?.free && item.cost === "extra") pricedFree = true;
      if (activity?.off) off = true;
    }
  }
  if (elsewhere) found.push({ id: "placeElsewhere", question: "stops" });
  if (wrongActivity) found.push({ id: "activityElsewhere", question: "stops" });
  if (pricedFree) found.push({ id: "freeActivityPriced", question: "stops" });
  if (off) found.push({ id: "optionOff", question: "stops" });

  const inPrice = stops.flatMap((stop) => stop.doing).filter((item) => item.cost === "included");
  if (stops.length > 0 && inPrice.length === 0) {
    found.push({ id: "nothingInPrice", question: "stops" });
  } else if (new Set(stops.map((stop) => stop.place)).size === 1 && inPrice.length < 2) {
    found.push({ id: "oneStopNeedsTwoActivities", question: "stops" });
  }
  if (paidLines(a, options) > LIMITS.paidLines) {
    found.push({ id: "tooManyPaidLines", question: "stops", values: { max: LIMITS.paidLines } });
  }

  if (a.length === "day" && a.start !== undefined && a.start === a.end) {
    found.push({ id: "sameTimes", question: "end" });
  }
  for (const load of dayLoads(a)) {
    if (load.used <= load.available) continue;
    found.push({
      id: a.length === "day" ? "timeTooLong" : "dayTooLong",
      question: "stops",
      values: { minutes: load.used, total: load.available, day: load.day },
    });
  }
  const firstDay = timedStops(a).filter((item) => item.day === 1);
  for (const { stop, arrive, leave, index } of firstDay) {
    if (arrive === null || leave === null) continue;
    // Where the first day ends, they stay for the night.
    const stays = a.length === "overnight" && index === firstDay.at(-1)?.index;
    const until = stays ? Math.max(leave, firstDayEnds(a)) : leave;
    for (const item of stop.doing) {
      if (happensThen(item.id, arrive, until)) continue;
      found.push({
        id: "wrongTimeOfDay",
        question: "stops",
        values: {
          activity: item.id,
          place: stop.place,
          from: toClock(arrive),
          until: toClock(until),
        },
      });
    }
  }
  if (a.length === "overnight" && a.nights !== undefined && stops.length > 0) {
    const last = a.nights + 1;
    for (let day = 1; day <= last; day++) {
      if (!stops.some((stop) => (stop.day ?? 1) === day)) {
        found.push({ id: "dayWithoutStop", question: "stops", values: { day } });
      }
    }
    if (stops.some((stop) => (stop.day ?? 1) > last)) {
      found.push({ id: "dayAfterTrip", question: "stops" });
    }
  }
  for (const meal of a.meals ?? []) {
    if (meal.cost !== "included") continue;
    if (a.length === "overnight") {
      if (a.nights !== undefined && (meal.times ?? 1) > a.nights + 1) {
        found.push({ id: "mealTooOften", question: "meals", values: { meal: meal.id } });
      }
    } else if (
      meal.at &&
      meal.at !== ON_THE_ROAD &&
      !stops.some((stop) => stop.place === meal.at)
    ) {
      found.push({ id: "mealNotOnPlan", question: "meals", values: { meal: meal.id } });
    }
  }

  if (a.groupMin !== undefined && a.groupMax !== undefined && a.groupMin > a.groupMax) {
    found.push({ id: "groupMinAboveMax", question: "groupMin" });
  }
  if (a.audience?.includes("families") && (a.minAge ?? 0) >= GROWN_UP_AGE) {
    found.push({ id: "familiesAdultsOnly", question: "audience", values: { age: a.minAge } });
  }
  if (takesChildren(a) && a.children === "less") {
    if (a.childMaxAge !== undefined && a.childMaxAge < (a.minAge ?? 0)) {
      found.push({ id: "childAgeBelowMinimum", question: "childMaxAge" });
    }
    if (a.childPrice !== undefined && a.price !== undefined && a.childPrice >= a.price) {
      found.push({ id: "childPriceNotLower", question: "childPrice" });
    }
  }
  for (const question of QUESTIONS) {
    if (!question.alone) continue;
    const value = a[question.id] as readonly string[] | undefined;
    if (value && value.length > 1 && value.includes(question.alone)) {
      found.push({ id: "standsAlone", question: question.id });
    }
  }
  return found;
}

/** Clashes that only say the plan is not finished: no reproach while its stops are being filled in. */
const UNFINISHED = new Set<Clash["id"]>([
  "nothingInPrice",
  "oneStopNeedsTwoActivities",
  "dayWithoutStop",
]);

/** The clashes worth showing now. Publishing still counts every one of them (`isComplete`). */
export function shownClashes(answers: Answers, options: TripOptions): Clash[] {
  const planOpen = openQuestions(answers, options).some((question) => question.id === "stops");
  return clashes(answers, options).filter((clash) => !(planOpen && UNFINISHED.has(clash.id)));
}

export function isComplete(answers: Answers, options: TripOptions): boolean {
  return openQuestions(answers, options).length === 0 && clashes(answers, options).length === 0;
}

// ------------------------------------------------------------------------------ photos

/** The photo boxes these answers ask for (mirrored by `private.trip_photo_boxes`). */
export function photoBoxes(answers: Answers): PhotoBox[] {
  const boxes: PhotoBox[] = ["cover", "place", "activity", "group"];
  if (new Set((answers.stops ?? []).map((stop) => stop.place)).size > 1) boxes.push("second_place");
  if (answers.meals?.some((meal) => meal.cost === "included")) boxes.push("food");
  if (answers.length === "overnight") boxes.push("room");
  if (hasVehicle(answers)) boxes.push("vehicle");
  return boxes;
}
