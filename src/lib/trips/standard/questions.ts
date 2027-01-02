import { type AnswerId, type Answers, placeKey, type Stop } from "./answers";
import {
  BRING_ALWAYS,
  DAY_BOXES,
  DAY_PLAN,
  LIMITS,
  MEALS,
  ON_THE_ROAD,
  OTHER,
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
import { upgradeAnswers } from "./upgrade";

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
  | "pick"
  | "several"
  | "number"
  | "duration"
  | "time"
  | "stops"
  | "meals"
  | "gearPrices"
  | "own"
  | "dates"
  | "text"
  | "meetingPoints";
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
  // An offer has no destination of its own: its stops say where it goes (spec 0033).
  { id: "destination", chapter: "basics", kind: "pick", when: (_, o) => !o.offer },
  { id: "date", chapter: "basics", kind: "pick", when: (_, o) => Boolean(o.offer) },
  // Spec 0035: a public trip may leave from several cities; an offer leaves from its request's city.
  { id: "city", chapter: "basics", kind: "pick", when: (_, o) => Boolean(o.offer) },
  { id: "cities", chapter: "basics", kind: "several", when: (_, o) => !o.offer },
  { id: "length", chapter: "basics", kind: "pick" },
  { id: "nights", chapter: "basics", kind: "number", when: (a) => a.length === "overnight" },
  { id: "stay", chapter: "basics", kind: "pick", when: (a) => a.length === "overnight" },
  {
    id: "stayOther",
    chapter: "basics",
    kind: "text",
    when: (a) => a.length === "overnight" && a.stay === OTHER,
  },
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
  { id: "own", chapter: "plan", kind: "own", when: (_, o) => (o.offer?.own.length ?? 0) > 0 },
  // Spec 0040 (owner 2027-01-02): a public trip no longer asks about a shop; a shop can be an activity.
  { id: "shopping", chapter: "plan", kind: "pick", when: (_, o) => Boolean(o.offer) },

  { id: "join", chapter: "travel", kind: "pick" },
  {
    id: "meetingPoint",
    chapter: "travel",
    kind: "pick",
    when: (a, o) => Boolean(o.offer) && meets(a),
  },
  {
    id: "meetingPoints",
    chapter: "travel",
    kind: "meetingPoints",
    when: (a, o) => !o.offer && meets(a),
  },
  { id: "vehicle", chapter: "travel", kind: "pick" },
  { id: "ac", chapter: "travel", kind: "pick", when: hasVehicle },
  { id: "driveMinutes", chapter: "travel", kind: "duration", when: hasVehicle },

  { id: "meals", chapter: "included", kind: "meals" },
  // Spec 0040: nor which drinks are in the price.
  { id: "drinks", chapter: "included", kind: "pick", when: (_, o) => Boolean(o.offer) },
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

  { id: "priceBasis", chapter: "price", kind: "pick", when: (_, o) => Boolean(o.offer) },
  {
    id: "groupPrice",
    chapter: "price",
    kind: "number",
    when: (a, o) => Boolean(o.offer) && a.priceBasis === "group",
  },
  {
    id: "price",
    chapter: "price",
    kind: "number",
    when: (a, o) => !o.offer || a.priceBasis === "person",
  },
  { id: "children", chapter: "price", kind: "pick", when: takesChildren },
  {
    id: "childPrice",
    chapter: "price",
    kind: "number",
    when: (a, o) => takesChildren(a, o) && a.children === "less",
  },
  {
    id: "childMaxAge",
    chapter: "price",
    kind: "number",
    when: (a, o) => takesChildren(a, o) && a.children === "less",
  },
  // Spec 0034: dates and their own prices, before the trip is live. Never required; an offer has its date.
  { id: "dates", chapter: "price", kind: "dates", when: (_, o) => !o.offer },
];

/** Spec 0035: the cities a trip leaves from: a public trip's list, or an offer's one city. */
export function citiesOf(answers: Answers): string[] {
  return answers.cities ?? (answers.city ? [answers.city] : []);
}
/** Spec 0035: the meeting points, in the order of the cities they are in. */
export function meetingPointsOf(answers: Answers): string[] {
  return answers.meetingPoints ?? (answers.meetingPoint ? [answers.meetingPoint] : []);
}
/** Spec 0040: the meeting point the agency named itself in a city, if it did. */
export function ownMeetingIn(answers: Answers, city: string) {
  return answers.meetingOwn?.find((item) => item.city === city);
}

/**
 * Spec 0040 (owner 2027-01-02): a public trip's plan is its days, each one stop with no place
 * (`DAY_PLAN`). An older draft's places are read as days by `upgradeAnswers`.
 */
export function isDayPlan(stop: Pick<Stop, "place">): boolean {
  return stop.place === DAY_PLAN;
}
/** The number of days a trip's plan has. */
export function planDays(answers: Answers): number {
  return answers.length === "overnight" ? (answers.nights ?? 1) + 1 : 1;
}

/** Travelers may come to the meeting point (spec 0034: alone, or as one of two ways). */
export function meets(answers: Answers): boolean {
  return answers.join === "meeting" || answers.join === "both";
}
/** Travelers may be picked up from their hotel. */
export function picksUp(answers: Answers): boolean {
  return answers.join === "hotel" || answers.join === "both";
}

/** Spec 0034: whether a public trip's planned dates take a child price (the same rule as the clash). */
export function datesTakeChildPrices(answers: Answers): boolean {
  return answers.minAge !== undefined && answers.minAge < CHILD_AGE && answers.children === "less";
}

function takesChildren(answers: Answers, { offer }: TripOptions): boolean {
  // An offer asks only when a child comes and the price counts people.
  if (offer) return offer.childAges.length > 0 && answers.priceBasis === "person";
  return answers.minAge !== undefined && answers.minAge < CHILD_AGE;
}

const activityOf = (options: TripOptions, id: string) =>
  options.activities.find((activity) => activity.code === id);

/** Activities in the price that need equipment, each once; two with the same equipment share it. */
export function gearNeeded(answers: Answers, options: TripOptions): ActivityOption[] {
  const ids = (answers.stops ?? []).flatMap((stop) =>
    [...stop.doing, ...listedTyped(stop, options)]
      .filter((item) => item.cost === "included")
      .map((item) => item.id!),
  );
  return [...new Set(ids)]
    .map((id) => activityOf(options, id))
    .filter((activity): activity is ActivityOption => Boolean(activity?.gear))
    .filter((activity, index, all) => all.findIndex((x) => x.gear === activity.gear) === index);
}

/** Spec 0040: a public trip's activities picked from Leal's list (the rest are in the agency's words). */
function listedTyped(stop: Stop, options: TripOptions) {
  return options.offer ? [] : (stop.typed ?? []).filter((item) => item.id !== undefined);
}

/** What renting this activity's equipment costs, once the agency said it. */
export function gearPrice(answers: Answers, activity: string): number | undefined {
  return answers.gearPrices?.find((item) => item.id === activity)?.egp;
}

/** What the offer answers to the traveler's own activities, with their words; none on a public trip. */
export function ownActivities(answers: Answers, options: TripOptions) {
  return (options.offer?.own ?? []).map((text, index) => {
    const answer = answers.own?.find((item) => item.n === index + 1);
    return { n: index + 1, text, cost: answer?.cost, egp: answer?.egp };
  });
}

/**
 * The destinations of a trip, the main one first: the answer itself, or on an offer where its stops
 * are (spec 0033: a request can name several places).
 */
export function destinationsOf(answers: Answers, options: TripOptions): string[] {
  if (!options.offer) return answers.destination ? [answers.destination] : [];
  const stops = plannedStops(answers).map((item) => item.stop);
  const slugs = [...stops.filter((stop) => stop.main), ...stops].flatMap(
    (stop) => options.places.find((place) => place.code === stop.place)?.destination ?? [],
  );
  return [...new Set(slugs)];
}

/** Costs a traveler pays on the day: entry tickets, extras, and rented equipment. */
export function paidLines(answers: Answers, options: TripOptions): number {
  const stops = answers.stops ?? [];
  const tickets = stops.filter((stop) => stop.ticket === "extra").length;
  const extras = stops
    .flatMap((stop) => [...stop.doing, ...(options.offer ? [] : (stop.typed ?? []))])
    .filter((item) => item.cost === "extra").length;
  const gear = answers.gear === "extra" ? gearNeeded(answers, options).length : 0;
  const own = ownActivities(answers, options).filter((item) => item.cost === "extra").length;
  return tickets + extras + gear + own;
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
  const doing = (answers.stops ?? []).flatMap((stop) => [
    ...stop.doing,
    ...listedTyped(stop, options),
  ]);
  const fromPlan = doing.flatMap((item) => activityOf(options, item.id!)?.bring ?? []);
  const cash = paidLines(answers, options) > 0 ? ["cash"] : [];
  return [...new Set([...fromPlan, ...cash])] as NonNullable<Answers["bring"]>;
}

export function askedQuestions(answers: Answers, options: TripOptions): Question[] {
  return QUESTIONS.filter((question) => !question.when || question.when(answers, options));
}

/** The questions the form shows: an offer leaves out what its request already answered. */
export function shownQuestions(answers: Answers, options: TripOptions): Question[] {
  return askedQuestions(answers, options).filter((question) => !isLocked(question, options));
}

function isLocked(question: Question, { offer }: TripOptions): boolean {
  return offer?.locked.includes(question.id) ?? false;
}

/** The form's steps: a step whose every question is locked is not there. */
export function chaptersOf(options: TripOptions): Chapter[] {
  return CHAPTERS.filter(
    (chapter) =>
      chapter === "photos" ||
      QUESTIONS.some((question) => question.chapter === chapter && !isLocked(question, options)),
  );
}

/**
 * The same answers without the ones nothing asks for any more, down to the details: a day trip loses
 * its nights and its stops' days, a free ticket loses its price. Two forms that say the same thing are
 * equal after this, so a page is "up to date" exactly when it is.
 */
export function withoutUnasked(given: Answers, options: TripOptions): Answers {
  // Spec 0035: a public trip's older answers, read in today's questions first.
  const answers = options.offer ? given : upgradeAnswers(given);
  const asked = new Set<string>(askedQuestions(answers, options).map((question) => question.id));
  // Spec 0040: the meeting points question also keeps the points the agency named itself.
  if (asked.has("meetingPoints")) asked.add("meetingOwn");
  const kept = Object.fromEntries(
    Object.entries(answers).filter(([id, value]) => asked.has(id) && value !== undefined),
  ) as Answers;
  const offer = Boolean(options.offer);
  /** A priced activity's answers, without those its cost or (on an offer) the agreed price leave out. */
  const pricedOnly = <T extends { cost?: string; samePrice?: string; optional?: string }>(
    item: T,
  ) => {
    const extra = item.cost === "extra";
    const foreign = !extra || offer || item.samePrice !== "no";
    return without(item, {
      egp: !extra,
      // Owner 2026-12-30: an offer has no price by nationality, and (spec 0035) nothing optional.
      foreignEgp: foreign,
      // Spec 0039: one every traveler has keeps its answer, in the trip price too.
      optional: offer || (!extra && item.optional !== "no"),
      samePrice: !extra || offer,
      // Spec 0039: an offer's price is in pounds; each price keeps its own currency.
      currency: !extra || offer,
      foreignCurrency: foreign,
    } as Partial<Record<keyof T, boolean>>);
  };
  const overnight = answers.length === "overnight";
  if (kept.stops) {
    // Spec 0034: an offer still asks the way from the stop before, except to the first of a day.
    const first = new Set(
      plannedStops(answers)
        .filter((item) => item.first)
        .map((item) => item.index),
    );
    kept.stops = kept.stops.map((stop, index) => {
      const typed = offer ? [] : (stop.typed ?? []).map(pricedOnly);
      return {
        ...without(stop, {
          day: !overnight,
          // Spec 0039: only an offer asks how long it stays.
          minutes: !offer,
          // Spec 0034: a public trip no longer asks the way between stops, so an old answer drops out.
          travel: !offer || first.has(index),
          // Spec 0035: only an offer asks the entry ticket and the main place.
          ticket: !offer,
          ticketEgp: !offer || stop.ticket !== "extra",
          main: !offer,
          placeName: offer || stop.place !== OTHER,
          typed: typed.length === 0,
        }),
        doing: stop.doing.map(pricedOnly),
        ...(typed.length > 0 ? { typed } : {}),
      };
    });
  }
  if (kept.meals) {
    kept.meals = kept.meals.map((meal) => {
      const out = meal.cost !== "included";
      // Spec 0040: a public trip's plan has no places, so it no longer says where a meal is.
      return without(meal, {
        style: out,
        at: out || overnight || !offer,
        times: out || !overnight,
      });
    });
  }
  if (kept.own) {
    const asked = ownActivities(answers, options).length;
    kept.own = kept.own
      .filter((item) => item.n <= asked)
      .sort((x, y) => x.n - y.n)
      .map((item) => without(item, { egp: item.cost !== "extra" }));
  }
  if (kept.meetingOwn) {
    const cities = citiesOf(answers);
    const mine = kept.meetingOwn.filter((item) => cities.includes(item.city));
    if (mine.length > 0) kept.meetingOwn = mine;
    else delete kept.meetingOwn;
  }
  // Spec 0034: planned dates become departures when the trip goes live; they are never part of a page.
  delete kept.dates;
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
      new Set(
        stops.flatMap((stop) => [
          ...stop.doing.map((item) => item.id),
          ...(stop.typed ?? []).flatMap((item) => item.id ?? []),
        ]),
      ),
    ),
    meetingPoints: keep(options.meetingPoints, new Set(live ? meetingPointsOf(live) : [])),
  };
}

export type StopGap =
  | "placeName"
  | "minutes"
  | "travel"
  | "day"
  | "ticket"
  | "ticketEgp"
  | "doing"
  | "cost"
  | "optional"
  | "samePrice"
  | "egp"
  | "foreignEgp";

/**
 * What a stop still lacks: the follow ups of one place on the plan. Spec 0034: only an offer asks the
 * way from the stop before (`way`, with `first` for the first stop of its day); a public trip does not.
 * Spec 0035: only an offer asks the entry ticket; a public trip asks of each priced activity whether
 * it is optional and whether Egyptians pay the same, and names a place that is not in the list.
 */
export function stopGaps(stop: Stop, answers: Answers, way?: { first: boolean }): StopGap[] {
  const gaps: StopGap[] = [];
  const offer = way !== undefined;
  const typed = offer ? [] : (stop.typed ?? []);
  if (!offer && stop.place === OTHER && stop.placeName === undefined) gaps.push("placeName");
  // Spec 0040: a day of the plan is its day.
  if (answers.length === "overnight" && stop.day === undefined) gaps.push("day");
  if (way && !way.first && stop.travel === undefined) gaps.push("travel");
  // Spec 0039 (owner 2026-12-31): a public trip no longer asks how long it stays at a place; an offer,
  // whose plan keeps a clock, still does.
  if (offer && stop.minutes === undefined) gaps.push("minutes");
  if (offer && stop.ticket === undefined) gaps.push("ticket");
  if (offer && stop.ticket === "extra" && stop.ticketEgp === undefined) gaps.push("ticketEgp");
  if (stop.doing.length === 0 && typed.length === 0) gaps.push("doing");
  const all = [...stop.doing, ...typed];
  const extra = all.filter((item) => item.cost === "extra");
  // Spec 0039: a public trip asks first whether travelers choose it; one in the price from before is
  // one every traveler has.
  if (!offer && all.some((item) => item.optional === undefined && item.cost !== "included")) {
    gaps.push("optional");
  }
  if (all.some((item) => item.cost === undefined)) gaps.push("cost");
  if (!offer && extra.some((item) => item.samePrice === undefined)) gaps.push("samePrice");
  if (extra.some((item) => item.egp === undefined)) gaps.push("egp");
  if (!offer && extra.some((item) => item.samePrice === "no" && item.foreignEgp === undefined)) {
    gaps.push("foreignEgp");
  }
  return gaps;
}

export function isAnswered(question: Question, answers: Answers, options: TripOptions): boolean {
  switch (question.kind) {
    case "stops": {
      const stops = plannedStops(answers);
      // Spec 0040: every day of a public trip's plan has at least one activity.
      if (
        !options.offer &&
        !Array.from({ length: planDays(answers) }, (_, at) => at + 1).every((day) =>
          stops.some(
            ({ stop }) =>
              (answers.length === "overnight" ? (stop.day ?? 1) : 1) === day &&
              stop.doing.length + (stop.typed?.length ?? 0) > 0,
          ),
        )
      ) {
        return false;
      }
      return (
        stops.length > 0 &&
        stops.every(
          ({ stop, first }) =>
            stopGaps(stop, answers, options.offer ? { first } : undefined).length === 0,
        )
      );
    }
    case "dates":
      return true;
    case "meetingPoints": {
      // Spec 0035: one meeting point in each city the trip leaves from.
      const points = meetingPointsOf(answers);
      // Spec 0040: or one the agency named itself.
      return citiesOf(answers).every(
        (city) =>
          ownMeetingIn(answers, city) !== undefined ||
          points.some(
            (code) => options.meetingPoints.find((item) => item.code === code)?.city === city,
          ),
      );
    }
    case "own":
      return ownActivities(answers, options).every(
        (item) => item.cost !== undefined && (item.cost !== "extra" || item.egp !== undefined),
      );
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
          (answers.length === "overnight"
            ? meal.times !== undefined
            : meal.at !== undefined || !options.offer)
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
    | "standsAlone"
    // Offers for a custom trip request (spec 0033).
    | "dateGone"
    | "placeMissing"
    | "childTooYoung"
    // Spec 0034: dates planned in the Pricing step.
    | "dateChildPriceUnasked"
    | "dateChildAboveAdult";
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
    /** A slug. */
    destination?: string;
    /** Clock times, HH:MM. */
    from?: string;
    until?: string;
    age?: number;
    /** YYYY-MM-DD */
    date?: string;
  };
};

/** Answers that contradict each other or the lists. A trip never goes live with one of these. */
export function clashes(answers: Answers, options: TripOptions): Clash[] {
  const found: Clash[] = [];
  const a = answers;
  const stops = a.stops ?? [];
  const { offer } = options;
  const allowed = offer ? offer.places : a.destination ? [a.destination] : [];

  if (offer) {
    if (a.date !== undefined && !offer.dates.includes(a.date)) {
      found.push({ id: "dateGone", question: "date" });
    }
    const youngest = Math.min(...offer.childAges);
    if (a.minAge !== undefined && a.minAge > youngest) {
      found.push({ id: "childTooYoung", question: "minAge", values: { age: youngest } });
    }
    const reached = destinationsOf(a, options);
    for (const destination of offer.named) {
      if (reached.includes(destination)) continue;
      found.push({ id: "placeMissing", question: "stops", values: { destination } });
    }
  } else if (a.destination && !options.destinations.some((item) => item.slug === a.destination)) {
    found.push({ id: "unknownDestination", question: "destination" });
  }
  if (meets(a)) {
    const question = offer ? "meetingPoint" : "meetingPoints";
    const cities = citiesOf(a);
    const points = meetingPointsOf(a).map((code) =>
      options.meetingPoints.find((item) => item.code === code),
    );
    const inCities = [
      ...points.map((point) => point?.city),
      ...(offer ? [] : (a.meetingOwn ?? []).map((item) => item.city)),
    ];
    if (
      (!offer && (a.meetingOwn ?? []).some((item) => !cities.includes(item.city))) ||
      points.some((point) => !point || !cities.includes(point.city)) ||
      new Set(inCities).size !== inCities.length
    ) {
      found.push({ id: "meetingPointElsewhere", question });
    } else if (points.some((point) => point?.off)) {
      found.push({ id: "pointOff", question });
    }
  }
  if (picksUp(a) && a.vehicle === "none") {
    found.push({ id: "hotelNeedsVehicle", question: "vehicle" });
  }

  const seen = new Set<string>();
  let elsewhere = false;
  let wrongActivity = false;
  let pricedFree = false;
  let off = false;
  for (const stop of stops) {
    // Spec 0035: a public trip's place in the agency's own words is in the trip's destination.
    const typedPlace = !offer && (stop.place === OTHER || isDayPlan(stop));
    const place = options.places.find((item) => item.code === stop.place);
    if (!typedPlace && (!place || !allowed.includes(place.destination))) elsewhere = true;
    // Spec 0040: an activity picked from Leal's list for a day of the plan.
    for (const item of offer ? [] : (stop.typed ?? [])) {
      if (item.id === undefined) continue;
      const activity = activityOf(options, item.id);
      if (!activity) wrongActivity = true;
      if (activity?.free && item.cost === "extra") pricedFree = true;
      if (activity?.off) off = true;
    }
    if (place?.off) off = true;
    const key = `${a.length === "overnight" ? (stop.day ?? 1) : 1}:${placeKey(stop)}`;
    if (seen.has(key)) found.push({ id: "placeTwice", question: "stops" });
    seen.add(key);
    // A place that is not in the lists has only activities in the agency's own words.
    if (stop.place === OTHER && !offer && stop.doing.length > 0) wrongActivity = true;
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

  const inPrice = [
    ...stops.flatMap((stop) => [...stop.doing, ...(options.offer ? [] : (stop.typed ?? []))]),
    ...ownActivities(a, options),
  ].filter((item) => item.cost === "included");
  if (stops.length > 0 && inPrice.length === 0) {
    found.push({ id: "nothingInPrice", question: "stops" });
  } else if (
    // Spec 0040: a plan of days has no places, so this rule is about an offer's places only.
    !stops.every(isDayPlan) &&
    new Set(stops.map(placeKey)).size === 1 &&
    inPrice.length < 2
  ) {
    found.push({ id: "oneStopNeedsTwoActivities", question: "stops" });
  }
  if (paidLines(a, options) > LIMITS.paidLines) {
    found.push({ id: "tooManyPaidLines", question: "stops", values: { max: LIMITS.paidLines } });
  }

  if (a.length === "day" && a.start !== undefined && a.start === a.end) {
    found.push({ id: "sameTimes", question: "end" });
  }
  // Spec 0039: on a public trip only the drive counts, since it no longer asks how long it stays.
  for (const load of dayLoads(a, Boolean(offer))) {
    if (load.used <= load.available) continue;
    found.push({
      id: a.length === "day" ? "timeTooLong" : "dayTooLong",
      question: "stops",
      values: { minutes: load.used, total: load.available, day: load.day },
    });
  }
  // Spec 0034: only an offer's stops have a clock (a public trip no longer asks the way between
  // them), so only an offer is checked for an activity at the wrong hour.
  const firstDay = offer ? timedStops(a, true).filter((item) => item.day === 1) : [];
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
      // Spec 0040: a public trip's plan has no places, so it does not say where a meal is.
      offer &&
      meal.at &&
      meal.at !== ON_THE_ROAD &&
      !stops.some((stop) => stop.place === meal.at)
    ) {
      found.push({ id: "mealNotOnPlan", question: "meals", values: { meal: meal.id } });
    }
  }

  if (!offer) {
    for (const date of a.dates ?? []) {
      const adult = date.price ?? a.price;
      const childrenPay = options.offer ? false : datesTakeChildPrices(a);
      if (date.childPrice !== undefined && !childrenPay) {
        found.push({ id: "dateChildPriceUnasked", question: "dates", values: { date: date.day } });
      } else if (
        childrenPay &&
        adult !== undefined &&
        (date.childPrice ?? a.childPrice) !== undefined &&
        (date.childPrice ?? a.childPrice)! > adult
      ) {
        found.push({ id: "dateChildAboveAdult", question: "dates", values: { date: date.day } });
      }
    }
  }
  if (a.groupMin !== undefined && a.groupMax !== undefined && a.groupMin > a.groupMax) {
    found.push({ id: "groupMinAboveMax", question: "groupMin" });
  }
  // On an offer the group is the traveler's, and `childTooYoung` compares the real ages.
  if (!offer && a.audience?.includes("families") && (a.minAge ?? 0) >= GROWN_UP_AGE) {
    found.push({ id: "familiesAdultsOnly", question: "audience", values: { age: a.minAge } });
  }
  if (takesChildren(a, options) && a.children === "less") {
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
  "placeMissing",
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
  // Spec 0040 (owner 2027-01-02): a cover, then the photos of each day of the plan.
  if ((answers.stops ?? []).every(isDayPlan)) {
    return ["cover", ...DAY_BOXES.slice(0, planDays(answers))];
  }
  const boxes: PhotoBox[] = ["cover", "place", "activity", "group"];
  // Spec 0035: two places the agency named itself are two places (mirrored by `private.trip_photo_boxes`).
  if (new Set((answers.stops ?? []).map(placeKey)).size > 1) boxes.push("second_place");
  if (answers.meals?.some((meal) => meal.cost === "included")) boxes.push("food");
  if (answers.length === "overnight") boxes.push("room");
  if (hasVehicle(answers)) boxes.push("vehicle");
  return boxes;
}
