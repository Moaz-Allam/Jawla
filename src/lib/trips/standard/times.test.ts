import { describe, expect, it } from "vitest";
import type { Answers, Stop } from "./answers";
import type { TripOptions } from "./lists";
import optionsFixture from "./options.fixture.json";
import { clashes } from "./questions";
import {
  dayLoads,
  endsNextDay,
  happensThen,
  plannedStops,
  timedStops,
  toClock,
  tripHours,
} from "./times";

// Spec 0031: the clock of a trip. The page prints these times, so they must follow from the answers.

const options = optionsFixture as TripOptions;
const stop = (place: string, over: Partial<Stop> = {}): Stop => ({ place, doing: [], ...over });
const day: Answers = {
  destination: "fayoum",
  length: "day",
  start: "08:00",
  end: "18:00",
  vehicle: "minibus",
  driveMinutes: 90,
  stops: [
    stop("tunis_village", { minutes: 60 }),
    stop("wadi_el_rayan", { minutes: 90, travel: 30 }),
    stop("magic_lake", { minutes: 120, travel: 15 }),
  ],
};
const clock = (answers: Answers) =>
  timedStops(answers).map((item) => (item.arrive === null ? null : toClock(item.arrive)));
const ids = (answers: Answers) => clashes(answers, options).map((item) => item.id);

describe("a day trip's clock", () => {
  // Spec 0034: the way between stops is no longer asked, so no stop has a clock time of its own.
  // Spec 0039: nor its stays, which a public trip no longer asks; an offer counts both.
  it("counts the drive, never an old answer's stays or way between the stops", () => {
    expect(clock(day)).toEqual([null, null, null]);
    expect(dayLoads(day)).toEqual([{ day: 1, used: 90 * 2, available: 600 }]);
    expect(dayLoads(day, true)).toEqual([
      { day: 1, used: 90 * 2 + 60 + 90 + 30 + 120 + 15, available: 600 },
    ]);
  });

  it("refuses a plan that is longer than the trip", () => {
    expect(ids(day)).not.toContain("timeTooLong");
    const stays = structuredClone(day);
    stays.stops![1]!.minutes = 400;
    expect(ids(stays)).not.toContain("timeTooLong");
    expect(ids({ ...day, driveMinutes: 301 })).toContain("timeTooLong");
    const far = structuredClone(day);
    far.stops![1]!.travel = 600;
    expect(ids(far)).not.toContain("timeTooLong");
  });

  it("may end after midnight, but not at the minute it starts", () => {
    const late = { ...day, start: "16:00", end: "02:00" };
    expect(tripHours(late)).toBe(10);
    expect(endsNextDay(late)).toBe(true);
    expect(endsNextDay(day)).toBe(false);
    expect(ids({ ...day, end: "08:00" })).toContain("sameTimes");
  });

  it("has one length everywhere, to the half hour", () => {
    expect(tripHours({ ...day, end: "18:10" })).toBe(10);
    expect(tripHours({ ...day, end: "18:20" })).toBe(10.5);
    expect(tripHours({ ...day, end: "08:10" })).toBe(0.5);
  });
});

describe("an overnight trip's days", () => {
  const trip: Answers = {
    ...day,
    length: "overnight",
    nights: 1,
    start: "09:00",
    end: "17:00",
    driveMinutes: 120,
    stops: [
      stop("magic_lake", { day: 2, minutes: 120, travel: 30 }),
      stop("tunis_village", { day: 1, minutes: 60 }),
      stop("wadi_el_rayan", { day: 2, minutes: 60 }),
    ],
  };

  it("read in order, and only the first day has a clock", () => {
    expect(plannedStops(trip).map((item) => [item.stop.place, item.day, item.first])).toEqual([
      ["tunis_village", 1, true],
      ["magic_lake", 2, true],
      ["wadi_el_rayan", 2, false],
    ]);
    expect(clock(trip)).toEqual([null, null, null]);
  });

  it("each have their own room: the first after leaving, the last before coming back", () => {
    expect(dayLoads(trip)).toEqual([
      { day: 1, used: 120, available: 900 },
      { day: 2, used: 120, available: 1020 },
    ]);
    const early = { ...trip, end: "04:30" };
    expect(dayLoads(early)[1]!.available).toBe(1440 + 270);
    const night = { ...trip, start: "22:00" };
    expect(dayLoads(night)[0]!.available).toBe(2 * 1440 - 1320);
  });

  it("are refused when one holds too much, by its number", () => {
    const full = { ...trip, end: "05:00", driveMinutes: 301 };
    expect(clashes(full, options).find((item) => item.id === "dayTooLong")?.values).toMatchObject({
      day: 2,
    });
    expect(ids(trip)).not.toContain("dayTooLong");
  });
});

describe("the hour of an activity", () => {
  // Spec 0034: without a clock per stop the form no longer judges the hour; the helper stays for offers' text.
  it("is no longer refused at a stop, whatever the trip's times", () => {
    const at = (id: string, start: string) =>
      ids({
        ...day,
        start,
        end: "23:00",
        stops: [stop("magic_lake", { minutes: 60, doing: [{ id, cost: "included" }] })],
      });
    expect(at("sunset", "08:00")).not.toContain("wrongTimeOfDay");
    expect(happensThen("sunrise", 1440 + 300, 1440 + 360)).toBe(true);
    expect(happensThen("sunrise", 600, 660)).toBe(false);
  });
});
