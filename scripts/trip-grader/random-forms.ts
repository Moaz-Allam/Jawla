import { type Answers, answersSchema, type Stop, type Typed } from "@/lib/trips/standard/answers";
import {
  AUDIENCES,
  BOXES_WITH_PEOPLE,
  BRING,
  CHILDREN,
  CITIES,
  DRINKS,
  EFFORTS,
  GEAR,
  JOINS,
  LANGUAGES,
  LENGTHS,
  LIMITS,
  MEAL_STYLES,
  MEALS,
  NOT_ALLOWED,
  NOT_SUITABLE,
  DAY_PLAN,
  PHOTO_RULES,
  TRIP_STAYS,
  type TripOptions,
  VEHICLES,
  YES_NO,
} from "@/lib/trips/standard/lists";
import {
  askedQuestions,
  gearNeeded,
  isComplete,
  photoBoxes,
  QUESTIONS,
  type Question,
} from "@/lib/trips/standard/questions";
import type { GradedPhoto } from "./grade";

// Finished forms with random answers (same seed, same forms), to prove the point of a closed form:
// whatever an agency picks, a form that lets them publish makes a page that scores 100.

export function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!;
  const some = <T>(list: readonly T[], min: number, max: number): T[] => {
    const pool = [...list];
    const out: T[] = [];
    for (let i = int(min, Math.min(max, pool.length)); i > 0 && pool.length > 0; i--) {
      out.push(pool.splice(int(0, pool.length - 1), 1)[0]!);
    }
    return out;
  };
  return { next, int, pick, some };
}
type Random = ReturnType<typeof generator>;

const PICKS: Partial<Record<Question["id"], readonly string[]>> = {
  length: LENGTHS,
  stay: TRIP_STAYS,
  effort: EFFORTS,
  shopping: YES_NO,
  join: JOINS,
  vehicle: VEHICLES,
  ac: YES_NO,
  drinks: DRINKS,
  gear: GEAR,
  photography: YES_NO,
  children: CHILDREN,
  languages: LANGUAGES,
  audience: AUDIENCES,
  notSuitable: NOT_SUITABLE,
  bring: BRING,
  notAllowed: NOT_ALLOWED,
};

function answer(question: Question, a: Answers, r: Random, options: TripOptions): unknown {
  switch (question.id) {
    case "destination":
      return r.pick(options.destinations).slug;
    case "city":
      return r.pick(CITIES);
    case "meetingPoint":
      return r.pick(options.meetingPoints.filter((point) => point.city === a.city))?.code;
    // Spec 0035: one or two cities; a city with no meeting point would leave the form open.
    case "cities": {
      const listed = CITIES.filter((city) =>
        options.meetingPoints.some((point) => point.city === city && !point.off),
      );
      return r.some(listed.length > 0 ? listed : CITIES, 1, 2);
    }
    case "meetingPoints":
      return (a.cities ?? []).flatMap(
        (city) =>
          r.pick(options.meetingPoints.filter((point) => point.city === city && !point.off))
            ?.code ?? [],
      );
    case "stayOther":
      return "Nubian guest house, double room";
    case "start":
      return `${String(r.int(4, 9)).padStart(2, "0")}:${r.pick(["00", "15", "30"])}`;
    case "end":
      return `${r.int(13, 23)}:${r.pick(["00", "30"])}`;
    case "nights":
      return r.int(1, 3);
    case "groupMax":
      return r.int(LIMITS.groupMax.min, LIMITS.groupMax.max);
    case "groupMin":
      return r.int(1, 12);
    case "minAge":
      return r.pick([0, 0, 6, 8, 12, 18]);
    case "driveMinutes":
      return r.int(1, 30) * 10;
    case "gearPrices":
      return gearNeeded(a, options).map((activity) => ({
        id: activity.code,
        egp: r.int(20, 400),
      }));
    case "price":
      return r.int(200, 9000);
    case "childPrice":
      return r.int(100, 5000);
    case "childMaxAge":
      return r.int(LIMITS.childMaxAge.min, LIMITS.childMaxAge.max);
    case "stops": {
      // Spec 0040: a public trip's plan is its days, each with its activities in order, picked from
      // the list of the destination's places (with their id) or typed.
      const here = [
        ...new Set(
          options.places
            .filter((place) => place.destination === a.destination)
            .flatMap((place) => place.do),
        ),
      ];
      const days = a.length === "overnight" ? (a.nights ?? 1) + 1 : 1;
      return Array.from({ length: days }, (_, at): Stop => ({
        place: DAY_PLAN,
        ...(a.length === "overnight" ? { day: at + 1 } : {}),
        doing: [],
        typed: r.some(here, 1, 5).flatMap((id): Typed[] => {
          const activity = options.activities.find((item) => item.code === id);
          if (!activity) return [];
          const extra = !activity.free && r.next() < 0.3;
          const two = extra && r.next() < 0.5;
          const listed = r.next() < 0.6;
          return [
            {
              text: activity.label,
              ...(listed ? { id: activity.code } : {}),
              ...(r.next() < 0.5 ? { about: `${activity.label} with the group.` } : {}),
              cost: extra ? "extra" : "included",
              ...(extra
                ? {
                    optional: r.pick(YES_NO),
                    samePrice: two ? "no" : "yes",
                    egp: r.int(50, 900),
                    ...(two ? { foreignEgp: r.int(900, 2000) } : {}),
                  }
                : {}),
            },
          ];
        }),
      }));
    }
    case "meals":
      return MEALS.map((id) =>
        r.next() < 0.5
          ? {
              id,
              cost: "included",
              style: r.pick(MEAL_STYLES),
              // Spec 0040: a public trip no longer says where a meal is.
              ...(a.length === "overnight" ? { times: r.int(1, (a.nights ?? 1) + 1) } : {}),
            }
          : { id, cost: "extra" },
      );
    default: {
      const values = PICKS[question.id] ?? [];
      if (question.kind === "pick") return r.pick(values);
      if (question.alone && r.next() < 0.3) return [question.alone];
      // Now and then the ID is left out: the form must refuse that.
      const locked = question.id === "bring" && r.next() < 0.95 ? ["id"] : [];
      const free = values.filter((id) => id !== question.alone && id !== "id");
      return [...locked, ...r.some(free, question.id === "bring" ? 3 : 1, 6)];
    }
  }
}

/** One plain photo in every box the answers ask for, then extra ones up to the minimum. */
export function goodPhotos(answers: Answers): GradedPhoto[] {
  const boxes: string[] = [...photoBoxes(answers)];
  // Spec 0040: a plan of days takes more photos on its first day.
  const extra = boxes.includes("day_1") ? "day_1" : "more";
  while (boxes.length < PHOTO_RULES.min) boxes.push(extra);
  return boxes.map((slot) => ({
    slot,
    width: 1600,
    height: 1067,
    text: false,
    people: (BOXES_WITH_PEOPLE as readonly string[]).includes(slot),
  }));
}

/** `count` forms that may go live, and how many were refused on the way. */
export function randomForms(count: number, options: TripOptions, seed = 31) {
  const r = generator(seed);
  const forms: Answers[] = [];
  let refused = 0;
  while (forms.length < count) {
    const a: Record<string, unknown> = {};
    for (const question of QUESTIONS) {
      if (askedQuestions(a as Answers, options).includes(question)) {
        const value = answer(question, a as Answers, r, options);
        if (value !== undefined) a[question.id] = value;
      }
    }
    const form = answersSchema.parse(a);
    if (isComplete(form, options)) forms.push(form);
    else refused++;
  }
  return { forms, refused };
}
