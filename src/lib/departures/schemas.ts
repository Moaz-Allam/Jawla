import { z } from "zod";
import { egpToPiasters, optionalWholeEgp } from "@/lib/trips/schemas";

// Admin input for departures (spec 0004 AC-1 to AC-5). The database checks everything again; these
// give fast, specific messages. Dates and times are Cairo wall clock values (Q16), turned into an
// instant only by Postgres (`private.cairo_instant`).

export const DEPARTURE_SEATS_MAX = 500;
export const DEPARTURE_DATES_MAX = 30;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** A real calendar date written `YYYY-MM-DD`. */
export function isLocalDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year = 0, month = 0, day = 0] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const localDate = z.string("invalid_date").trim().refine(isLocalDate, "invalid_date");
const localTime = z.string("invalid_time").trim().regex(TIME_PATTERN, "invalid_time");

/** Whole seats from `min` to 500, typed as text or a number. */
function seats(min: number) {
  return z
    .union([z.string(), z.number()], { message: "invalid_seats" })
    .transform((value, context) => {
      const count = typeof value === "string" ? Number(value.trim()) : value;
      if (
        (typeof value === "string" && value.trim() === "") ||
        !Number.isInteger(count) ||
        count < min ||
        count > DEPARTURE_SEATS_MAX
      ) {
        context.addIssue({ code: "custom", message: "invalid_seats" });
        return z.NEVER;
      }
      return count;
    });
}

/**
 * Spec 0024: a date's own prices in whole EGP, both optional (empty follows the trip). A child price
 * above the adult price is caught here when both are typed; the database checks the prices the date
 * really sells at (`date_price_conflict`).
 */
const datePrices = {
  adultPriceEgp: optionalWholeEgp("invalid_price"),
  childPriceEgp: optionalWholeEgp("invalid_child_price"),
};

function checkDatePrices(
  input: { adultPriceEgp: number | null; childPriceEgp: number | null },
  context: z.RefinementCtx,
) {
  if (
    input.adultPriceEgp !== null &&
    input.childPriceEgp !== null &&
    input.childPriceEgp > input.adultPriceEgp
  ) {
    context.addIssue({ code: "custom", message: "child_price_above_adult" });
  }
}

/** Piasters for the database; left out (the function's default, null) to follow the trip. */
export function datePricePiasters(egp: number | null): number | undefined {
  return egp === null ? undefined : egpToPiasters(egp);
}

/** AC-2: several dates at one time and seat count. Duplicates are caught by the action (it names the date). */
export const createDeparturesSchema = z
  .object({
    tripId: z.uuid("not_found"),
    dates: z
      .array(localDate, "invalid_date")
      .min(1, "no_dates")
      .max(DEPARTURE_DATES_MAX, "too_many_dates"),
    time: localTime,
    seats: seats(1),
    ...datePrices,
  })
  .superRefine(checkDatePrices);

export type CreateDeparturesInput = z.input<typeof createDeparturesSchema>;

/** AC-3, AC-4: one departure's date, time, and seats (seats may go down to 0 when nothing is taken). */
export const updateDepartureSchema = z
  .object({
    id: z.uuid("not_found"),
    date: localDate,
    time: localTime,
    seats: seats(0),
    ...datePrices,
  })
  .superRefine(checkDatePrices);

export type UpdateDepartureInput = z.input<typeof updateDepartureSchema>;

export const departureIdSchema = z.uuid("not_found");

/** The first date that appears twice, or null. */
export function firstDuplicate(dates: readonly string[]): string | null {
  const seen = new Set<string>();
  for (const date of dates) {
    if (seen.has(date)) return date;
    seen.add(date);
  }
  return null;
}
