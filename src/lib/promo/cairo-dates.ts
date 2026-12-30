// Promo code dates (spec 0032): admins pick Cairo calendar days. A code starts at the start of its
// first day and ends at the end of its last day, both in Egypt time, daylight saving included.

const PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Africa/Cairo",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Minutes Cairo is ahead of UTC at this instant (120 in winter, 180 in summer time). */
function cairoOffsetMinutes(at: number): number {
  const parts = PARTS.formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - Math.floor(at / 60000) * 60000) / 60000);
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The instant a Cairo calendar day (`YYYY-MM-DD`) starts. */
export function cairoDayStart(date: string): string {
  const match = DATE.exec(date);
  if (!match) throw new Error("cairoDayStart: not a YYYY-MM-DD date.");
  const midnight = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  let instant = midnight - cairoOffsetMinutes(midnight) * 60000;
  const second = cairoOffsetMinutes(instant);
  instant = midnight - second * 60000;
  return new Date(instant).toISOString();
}

/** The instant after a Cairo calendar day ends: the start of the next day. */
export function cairoDayEnd(date: string): string {
  const match = DATE.exec(date);
  if (!match) throw new Error("cairoDayEnd: not a YYYY-MM-DD date.");
  const next = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1));
  return cairoDayStart(next.toISOString().slice(0, 10));
}

/** The Cairo calendar day of an instant, as `YYYY-MM-DD`. */
export function cairoDay(instant: string | number): string {
  const parts = PARTS.formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The last Cairo day a code with this end works on (the day before its end instant). */
export function cairoLastDay(endsAt: string): string {
  return cairoDay(Date.parse(endsAt) - 1);
}

/** A code's first Cairo day, or with `last` its last one, as "Wed, Dec 30, 2026". */
export function promoDayLabel(
  instant: string,
  { last = false, localeTag = "en" }: { last?: boolean; localeTag?: string } = {},
): string {
  const day = last ? cairoLastDay(instant) : cairoDay(instant);
  return new Intl.DateTimeFormat(localeTag, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${day}T12:00:00Z`));
}
