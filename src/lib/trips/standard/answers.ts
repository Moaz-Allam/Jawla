import { z } from "zod";
import {
  AUDIENCES,
  BRING,
  CHILDREN,
  CITIES,
  COSTS,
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
  STAYS,
  TICKETS,
  VEHICLES,
  YES_NO,
} from "./lists";

// The answers of the standard trip form (spec 0031), as they are saved while an agency works: every
// answer may still be missing, but a given answer is always a value of a closed list, a number in
// range, or a clock time. There is no text field anywhere, and unknown keys are refused.

const whole = (range: { min: number; max: number }) => z.int().min(range.min).max(range.max);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** A code of `trip_options`, or a destination's slug. `rejectUnknownCodes` checks it exists. */
const code = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+([_-][a-z0-9]+)*$/);
const several = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .array(z.enum(values))
    .max(values.length)
    .refine((list) => new Set(list).size === list.length);

const doingSchema = z.strictObject({
  id: code,
  /** Asked beside each activity; missing until the agency says it. */
  cost: z.enum(COSTS).optional(),
  egp: whole(LIMITS.egp).optional(),
});
const stopSchema = z.strictObject({
  place: code,
  /** Overnight trips: which day, from 1. */
  day: whole({ min: 1, max: LIMITS.nights.max + 1 }).optional(),
  minutes: whole(LIMITS.stopMinutes).optional(),
  /** Minutes from the stop before it on the same day. */
  travel: whole(LIMITS.travelMinutes).optional(),
  /** The place the trip is about: it leads the title. */
  main: z.boolean().optional(),
  ticket: z.enum(TICKETS).optional(),
  ticketEgp: whole(LIMITS.egp).optional(),
  doing: z
    .array(doingSchema)
    .max(LIMITS.doing)
    .refine((list) => new Set(list.map((item) => item.id)).size === list.length),
});
const mealSchema = z.strictObject({
  id: z.enum(MEALS),
  cost: z.enum(COSTS),
  style: z.enum(MEAL_STYLES).optional(),
  /** A stop's place, or `road` for a meal on the drive (day trips only). */
  at: code.optional(),
  /** Overnight trips: on how many days. */
  times: whole({ min: 1, max: LIMITS.nights.max + 1 }).optional(),
});

export const answersSchema = z
  .strictObject({
    destination: code,
    city: z.enum(CITIES),
    length: z.enum(LENGTHS),
    nights: whole(LIMITS.nights),
    stay: z.enum(STAYS),
    start: time,
    end: time,
    groupMax: whole(LIMITS.groupMax),
    groupMin: whole({ min: 1, max: LIMITS.groupMax.max }),
    languages: several(LANGUAGES),
    minAge: whole(LIMITS.minAge),
    effort: z.enum(EFFORTS),
    audience: several(AUDIENCES),
    notSuitable: several(NOT_SUITABLE),
    stops: z.array(stopSchema).max(LIMITS.stops),
    shopping: z.enum(YES_NO),
    join: z.enum(JOINS),
    meetingPoint: code,
    vehicle: z.enum(VEHICLES),
    ac: z.enum(YES_NO),
    driveMinutes: whole(LIMITS.driveMinutes),
    meals: z
      .array(mealSchema)
      .max(MEALS.length)
      .refine((list) => new Set(list.map((item) => item.id)).size === list.length),
    drinks: z.enum(DRINKS),
    gear: z.enum(GEAR),
    /** The rental of each activity's equipment, for the full set. */
    gearPrices: z
      .array(z.strictObject({ id: code, egp: whole(LIMITS.egp) }))
      .max(LIMITS.stops * LIMITS.doing)
      .refine((list) => new Set(list.map((item) => item.id)).size === list.length),
    photography: z.enum(YES_NO),
    bring: several(BRING),
    notAllowed: several(NOT_ALLOWED),
    price: whole(LIMITS.egp),
    children: z.enum(CHILDREN),
    childPrice: whole(LIMITS.egp),
    childMaxAge: whole(LIMITS.childMaxAge),
  })
  .partial();

export type Answers = z.infer<typeof answersSchema>;
export type AnswerId = keyof Answers;
export type Stop = z.infer<typeof stopSchema>;
export type Doing = z.infer<typeof doingSchema>;
export type Meal = z.infer<typeof mealSchema>;

/** Stored answers, read back. Anything a list no longer knows is dropped, never guessed. */
export function readAnswers(value: unknown): Answers {
  const whole = answersSchema.safeParse(value);
  if (whole.success) return whole.data;
  if (typeof value !== "object" || value === null) return {};
  const kept: Record<string, unknown> = {};
  for (const [key, answer] of Object.entries(value)) {
    if (answersSchema.safeParse({ [key]: answer }).success) kept[key] = answer;
  }
  return answersSchema.parse(kept);
}
