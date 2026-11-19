import { z } from "zod";

// The seat editor's input (spec 0007 AC-6, AC-7). The database checks the same range
// (`invalid_seats`) and the floor (`allocation_below_floor`) under the departure lock.

export const SEATS_MIN = 0;
export const SEATS_MAX = 500;

export const setSeatsSchema = z.object(
  {
    departureId: z.uuid("not_found"),
    seats: z
      .number("invalid_seats")
      .int("invalid_seats")
      .min(SEATS_MIN, "invalid_seats")
      .max(SEATS_MAX, "invalid_seats"),
  },
  // Anything that is not an object (a form post, null) gets a closed code too, never Zod's text.
  "invalid_seats",
);

/** A typed field value as seats, or null when it is not a whole number from 0 to 500. */
export function parseSeatsInput(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= SEATS_MIN && value <= SEATS_MAX ? value : null;
}
