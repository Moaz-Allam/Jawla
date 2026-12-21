import { platform } from "@/config/platform";

// Owner 2026-12-21: a language switch (or a reload) keeps the date and travelers the tourist chose on
// a trip page. The choice lives in this tab's sessionStorage, per trip, and is only a starting point:
// the picker drops a date that is gone or full, and the hold checks everything again (rule 1).

export type PickerChoice = { departureId: string | null; adults: number; children: number };

const PREFIX = "leal:picker:";

function count(value: unknown, min: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= platform.maxTravelersPerBooking
    ? value
    : null;
}

/** A stored choice in its valid shape, else null (anything another script left there is ignored). */
export function parsePickerChoice(raw: string | null): PickerChoice | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const adults = count(record.adults, 1);
  const children = count(record.children, 0);
  const departureId =
    typeof record.departureId === "string" && /^[0-9a-f-]{36}$/i.test(record.departureId)
      ? record.departureId
      : record.departureId === null
        ? null
        : undefined;
  if (adults === null || children === null || departureId === undefined) return null;
  if (adults + children > platform.maxTravelersPerBooking) return null;
  return { departureId, adults, children };
}

export function readPickerChoice(tripId: string): PickerChoice | null {
  try {
    return parsePickerChoice(window.sessionStorage.getItem(PREFIX + tripId));
  } catch {
    // Storage blocked (private mode, a sandboxed frame): start fresh.
    return null;
  }
}

export function savePickerChoice(tripId: string, choice: PickerChoice): void {
  try {
    window.sessionStorage.setItem(PREFIX + tripId, JSON.stringify(choice));
  } catch {
    // Storage full or blocked: the choice is simply not kept.
  }
}
