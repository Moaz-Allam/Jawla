import type { Answers, Stop } from "./answers";

// The clock of a standard trip (spec 0031): when each stop starts and ends, and whether a day holds
// what is on it. The form, the page, and the server count the same way, so a page never shows a time
// that the plan does not add up to. Unit tested in times.test.ts.

const DAY = 1440;
/** Leaving this late, the first "day" is the night on the road and the day after it. */
const NIGHT_DEPARTURE = 18 * 60;
/** Being back before this hour on an overnight trip means the night after the last day. */
const SMALL_HOURS = 5 * 60;

export function hasVehicle(answers: Answers): boolean {
  return answers.vehicle !== undefined && answers.vehicle !== "none";
}

export const toMinutes = (clock: string): number => {
  const [hour, minute] = clock.split(":").map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
};

export const toClock = (minutes: number): string => {
  const inDay = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(inDay / 60)).padStart(2, "0")}:${String(inDay % 60).padStart(2, "0")}`;
};

/** Minutes from leaving to being back on a day trip (a trip may end after midnight). */
export function tripMinutes(answers: Answers): number | null {
  if (!answers.start || !answers.end) return null;
  const minutes = (toMinutes(answers.end) - toMinutes(answers.start) + DAY) % DAY;
  return minutes === 0 ? DAY : minutes;
}

/** The length every page, card, and search shows: to the nearest half hour, at least half an hour. */
export function tripHours(answers: Answers): number | null {
  const minutes = answers.length === "day" ? tripMinutes(answers) : null;
  return minutes === null ? null : Math.max(0.5, Math.round(minutes / 30) / 2);
}

/** The day trip comes back on the day after it left. */
export function endsNextDay(answers: Answers): boolean {
  return (
    answers.length === "day" &&
    answers.start !== undefined &&
    answers.end !== undefined &&
    toMinutes(answers.end) < toMinutes(answers.start)
  );
}

export type PlannedStop = {
  stop: Stop;
  /** Its place in the agency's own list. */
  index: number;
  day: number;
  /** The first stop of its day: the way there is the drive, or it starts where they slept. */
  first: boolean;
};

/** The stops as they happen: day by day, in the agency's order inside each day. */
export function plannedStops(answers: Answers): PlannedStop[] {
  const overnight = answers.length === "overnight";
  return (answers.stops ?? [])
    .map((stop, index) => ({ stop, index, day: overnight ? (stop.day ?? 1) : 1 }))
    .sort((a, b) => a.day - b.day || a.index - b.index)
    .map((item, at, all) => ({ ...item, first: all[at - 1]?.day !== item.day }));
}

export type TimedStop = PlannedStop & {
  /** Minutes from midnight of the first day; null on later days, or while an answer before it is open. */
  arrive: number | null;
  leave: number | null;
};

/**
 * The plan with its clock. Spec 0034 (owner 2026-12-30): a public trip no longer asks the way between
 * stops, so its stops have no time of their own; an offer for a custom trip still asks it
 * (`withTravel`), and its first day keeps a clock.
 */
export function timedStops(answers: Answers, withTravel = false): TimedStop[] {
  if (!withTravel) {
    return plannedStops(answers).map((item) => ({ ...item, arrive: null, leave: null }));
  }
  const drive =
    answers.vehicle === undefined ? null : hasVehicle(answers) ? answers.driveMinutes : 0;
  let now: number | null =
    answers.start === undefined || drive === undefined || drive === null
      ? null
      : toMinutes(answers.start) + drive;
  return plannedStops(answers).map((item) => {
    if (item.day > 1) return { ...item, arrive: null, leave: null };
    const travel = item.first ? 0 : item.stop.travel;
    const arrive: number | null = now === null || travel === undefined ? null : now + travel;
    const leave: number | null =
      arrive === null || item.stop.minutes === undefined ? null : arrive + item.stop.minutes;
    now = leave;
    return { ...item, arrive, leave };
  });
}

/** When the first day of an overnight trip is over. */
export function firstDayEnds(answers: Answers): number {
  return answers.start && toMinutes(answers.start) >= NIGHT_DEPARTURE ? 2 * DAY : DAY;
}

export type DayLoad = { day: number; used: number; available: number };

/** What each day holds, and how long it is. A day trip is one day, from leaving to being back. */
export function dayLoads(answers: Answers, withTravel = false): DayLoad[] {
  const drive = hasVehicle(answers) ? (answers.driveMinutes ?? 0) : 0;
  const spent = (day: number) =>
    plannedStops(answers)
      .filter((item) => item.day === day)
      .reduce(
        // Spec 0034: an old answer's way between stops no longer counts on a public trip; spec 0039: nor
        // its stays, since a public trip no longer asks them. An offer counts both.
        (sum, { stop, first }) =>
          sum + (withTravel ? (stop.minutes ?? 0) + (first ? 0 : (stop.travel ?? 0)) : 0),
        0,
      );
  if (answers.length === "day") {
    const total = tripMinutes(answers);
    return total === null ? [] : [{ day: 1, used: drive * 2 + spent(1), available: total }];
  }
  if (answers.length !== "overnight" || !answers.nights || !answers.start || !answers.end)
    return [];
  const last = answers.nights + 1;
  const back = toMinutes(answers.end);
  return Array.from({ length: last }, (_, index): DayLoad => {
    const day = index + 1;
    if (day === 1) {
      const available = firstDayEnds(answers) - toMinutes(answers.start!);
      return { day, used: drive + spent(day), available };
    }
    if (day === last) {
      const available = back < SMALL_HOURS ? back + DAY : back;
      return { day, used: spent(day) + drive, available };
    }
    return { day, used: spent(day), available: DAY };
  });
}

/**
 * Activities that belong to an hour of the day, all year round in Egypt (minutes from midnight; the
 * window may pass midnight). Everything else happens whenever the plan says.
 */
const HOURS: Record<string, readonly [number, number]> = {
  sunset: [16 * 60 + 30, 20 * 60 + 30],
  stargazing: [18 * 60, 29 * 60 + 30],
  sunrise: [4 * 60 + 30, 7 * 60 + 30],
};

/** Whether a stop from `arrive` to `leave` is there at the hour the activity needs. */
export function happensThen(activity: string, arrive: number, leave: number): boolean {
  const hours = HOURS[activity];
  if (!hours) return true;
  return [-DAY, 0, DAY].some((shift) => arrive < hours[1] + shift && leave > hours[0] + shift);
}
