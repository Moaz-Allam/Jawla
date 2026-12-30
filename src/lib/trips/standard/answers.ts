import { z } from "zod";
import { platform } from "@/config/platform";
import { containsContact } from "@/lib/agencies/contact";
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
  OWN_COSTS,
  PRICE_BASES,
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
  /** The price for Egyptians, or for everyone when `foreignEgp` is empty (spec 0034). */
  egp: whole(LIMITS.egp).optional(),
  /** Spec 0034: the price for everyone who is not Egyptian; empty means `egp` for everyone. */
  foreignEgp: whole(LIMITS.egp).optional(),
});
/** Spec 0034: an activity the agency typed itself. It shows only once a Leal admin approved it. */
const typedSchema = z.strictObject({
  text: z
    .string()
    .min(LIMITS.typedText.min)
    .max(LIMITS.typedText.max)
    .refine((value) => value === typedText(value))
    // Rule 3: no phone numbers, emails, or links on a trip page.
    .refine((value) => !containsContact(value)),
  cost: z.enum(COSTS).optional(),
  egp: whole(LIMITS.egp).optional(),
  foreignEgp: whole(LIMITS.egp).optional(),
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
  typed: z
    .array(typedSchema)
    .max(LIMITS.typed)
    .refine((list) => new Set(list.map((item) => typedKey(item.text))).size === list.length)
    .optional(),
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

const plannedDateSchema = z.strictObject({
  day: z.iso.date(),
  price: whole(LIMITS.egp).optional(),
  childPrice: whole(LIMITS.egp).optional(),
});

const tripAnswers = z.strictObject({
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
  /**
   * Spec 0034: dates planned in the Pricing step before the trip is live, each with its own price
   * or the trip's. Publishing turns them into departures; a live trip keeps its dates in the dates box.
   */
  dates: z
    .array(plannedDateSchema)
    .max(LIMITS.plannedDates)
    .refine((list) => new Set(list.map((item) => item.day)).size === list.length),
});

export const answersSchema = tripAnswers.partial();

const ownAnswerSchema = z.strictObject({
  /** Which of the request's own activities, from 1. */
  n: whole({ min: 1, max: platform.customTrips.ownActivities.max }),
  cost: z.enum(OWN_COSTS).optional(),
  egp: whole(LIMITS.egp).optional(),
});

/** An offer for a custom trip request (spec 0033) also says the day and how its price counts. */
export const offerAnswersSchema = tripAnswers
  .extend({
    // A trip for one is possible only here.
    groupMax: whole({ min: 1, max: LIMITS.groupMax.max }),
    date: z.iso.date(),
    own: z
      .array(ownAnswerSchema)
      .max(platform.customTrips.ownActivities.max)
      .refine((list) => new Set(list.map((item) => item.n)).size === list.length),
    priceBasis: z.enum(PRICE_BASES),
    groupPrice: whole(LIMITS.egp),
  })
  .partial();

export type Answers = z.infer<typeof offerAnswersSchema>;
export type Typed = z.infer<typeof typedSchema>;
export type PlannedDate = z.infer<typeof plannedDateSchema>;

/** A typed activity as it is kept: one line, single spaces. */
export function typedText(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}
/** Two typed activities are the same when they read the same, whatever the case. */
export function typedKey(value: string): string {
  return typedText(value).toLowerCase();
}
export type AnswerId = keyof Answers;
export type Stop = z.infer<typeof stopSchema>;
export type Doing = z.infer<typeof doingSchema>;
export type Meal = z.infer<typeof mealSchema>;
export type OwnAnswer = z.infer<typeof ownAnswerSchema>;

/** Stored answers, read back. Anything a list no longer knows is dropped, never guessed. */
export function readAnswers(
  value: unknown,
  schema: typeof answersSchema | typeof offerAnswersSchema = answersSchema,
): Answers {
  const whole = schema.safeParse(value);
  if (whole.success) return whole.data;
  if (typeof value !== "object" || value === null) return {};
  const kept: Record<string, unknown> = {};
  for (const [key, answer] of Object.entries(value)) {
    if (schema.safeParse({ [key]: answer }).success) kept[key] = answer;
  }
  return schema.parse(kept);
}
