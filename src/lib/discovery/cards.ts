import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { CAIRO_TIME_ZONE, cairoParts, cairoToday } from "@/lib/departures/time";
import { localeTag } from "@/lib/trips/format";

// The date line on a trip card (spec 0005 AC-3). Every fact comes from `api.trips_next_departures`,
// which counts seats exactly as checkout does; the browser computes nothing (rules 1 and 2).

export type NextDeparture = {
  tripId: string;
  hasOpenDates: boolean;
  departureId: string | null;
  departsAt: string | null;
  availableSeats: number | null;
};

export type DateLine =
  | { kind: "next"; departsAt: string; seats: number; low: boolean }
  | { kind: "soldOut" }
  | { kind: "none" };

/** No row (the trip vanished between reads) or no open date: "No dates available yet". */
export function dateLine(
  next: NextDeparture | undefined,
  lowSeatsThreshold: number = platform.lowSeatsThreshold,
): DateLine {
  if (!next || !next.hasOpenDates) return { kind: "none" };
  if (next.departsAt === null || next.availableSeats === null || next.availableSeats <= 0) {
    return { kind: "soldOut" };
  }
  return {
    kind: "next",
    departsAt: next.departsAt,
    seats: next.availableSeats,
    low: next.availableSeats <= lowSeatsThreshold,
  };
}

/** "Sat 18 Oct" in Egypt time, with the year when it is not the current Egypt year. */
export function formatCardDate(instant: string, locale: AppLocale, now: Date = new Date()): string {
  const sameYear = cairoParts(instant).date.slice(0, 4) === cairoToday(now).slice(0, 4);
  return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: CAIRO_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(new Date(instant));
}

/** Rows by trip id, for the cards of one page. */
export function nextByTrip(rows: readonly NextDeparture[]): Map<string, NextDeparture> {
  return new Map(rows.map((row) => [row.tripId, row]));
}
