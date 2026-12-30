import { localeTag } from "@/lib/trips/format";
import type { AppLocale } from "@/i18n/routing";

// Departures are always Africa/Cairo (Q16, spec 0004): every departure time is shown in Cairo time,
// whatever the visitor's own clock says. Pages label it "Egypt time".

export const CAIRO_TIME_ZONE = "Africa/Cairo";

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: CAIRO_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** An instant as its Cairo wall clock date (`YYYY-MM-DD`) and time (`HH:MM`). */
export function cairoParts(instant: string | Date): { date: string; time: string } {
  const parts = Object.fromEntries(
    partsFormat.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** Today's date in Cairo, `YYYY-MM-DD`. */
export function cairoToday(now: Date = new Date()): string {
  return cairoParts(now).date;
}

/** "Fri 16 Oct" in the page language (Western digits on Arabic pages). */
export function formatDepartureDay(instant: string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: CAIRO_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(instant));
}

/** "07:00" in Cairo time, 24 hour clock. */
export function formatDepartureTime(instant: string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: CAIRO_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(instant));
}

/** "Fri 16 Oct 2026, 07:00" for admin lists (English). */
export function formatDepartureDateTime(instant: string, locale: AppLocale = "en"): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: CAIRO_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(instant));
}

/** A Cairo calendar date (`YYYY-MM-DD`) as "Fri, Oct 16, 2026" for admin messages. */
export function formatLocalDate(date: string): string {
  return new Intl.DateTimeFormat("en", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** The same calendar date in the page language, "Friday 16 October 2026". */
export function formatTripDate(date: string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** The instant before which departures are inside the sales cutoff (AC-7). */
export function salesCloseBefore(now: Date, cutoffHours: number): Date {
  return new Date(now.getTime() + cutoffHours * 3_600_000);
}
