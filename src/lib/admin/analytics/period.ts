import { calendarDate } from "../operations-params";

// The period an admin dashboard page reports on, from the URL (`?range=30d`, or `?from=&to=` for a
// custom span). Pure. Every date is a Cairo calendar date (`YYYY-MM-DD`), inclusive at both ends, the
// same rule the admin filters use (spec 0009 AC-1). The previous period is the span of the same
// length that ends the day before, so a card can say "up 12% on the previous 30 days".

type Raw = Record<string, string | string[] | undefined>;

export const RANGE_PRESETS = ["7d", "30d", "90d", "12m", "ytd"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export type Grain = "day" | "week" | "month";

export type Period = {
  /** The preset, or `custom` when `from` and `to` came from the URL. */
  range: RangePreset | "custom";
  from: string;
  to: string;
  /** Number of days in the period, both ends included. */
  days: number;
  previous: { from: string; to: string };
  grain: Grain;
};

export const DEFAULT_RANGE: RangePreset = "30d";
const MAX_CUSTOM_DAYS = 3 * 366;

function first(raw: Raw, key: string): string | null {
  const value = raw[key];
  const text = (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
  return text === "" ? null : text;
}

/** `date` moved by `days` (negative goes back). */
export function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

/** Days from `from` to `to`, both included (1 for the same day). */
export function daySpan(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** Day buckets for short periods, weeks up to about four months, months beyond. */
export function grainFor(days: number): Grain {
  if (days <= 31) return "day";
  if (days <= 120) return "week";
  return "month";
}

function presetStart(range: RangePreset, today: string): string {
  switch (range) {
    case "7d":
      return addDays(today, -6);
    case "30d":
      return addDays(today, -29);
    case "90d":
      return addDays(today, -89);
    case "12m": {
      // The same day a year ago, plus one, so 12 whole months end today.
      const [y, m, d] = today.split("-").map(Number);
      const lastYear = new Date(Date.UTC(y! - 1, m! - 1, d!));
      return addDays(lastYear.toISOString().slice(0, 10), 1);
    }
    case "ytd":
      return `${today.slice(0, 4)}-01-01`;
  }
}

function build(range: Period["range"], from: string, to: string): Period {
  const days = daySpan(from, to);
  const previousTo = addDays(from, -1);
  return {
    range,
    from,
    to,
    days,
    previous: { from: addDays(previousTo, -(days - 1)), to: previousTo },
    grain: grainFor(days),
  };
}

/**
 * The period from the URL. A valid `from` and `to` (from on or before to, at most about three years,
 * not after today) make a custom period; otherwise the `range` preset, else 30 days.
 */
export function parsePeriod(
  raw: Raw,
  today: string,
  defaultRange: RangePreset = DEFAULT_RANGE,
): Period {
  const from = calendarDate(first(raw, "from"));
  const to = calendarDate(first(raw, "to"));
  if (from && to && from <= to && to <= today && daySpan(from, to) <= MAX_CUSTOM_DAYS) {
    return build("custom", from, to);
  }
  const range = RANGE_PRESETS.find((value) => value === first(raw, "range")) ?? defaultRange;
  return build(range, presetStart(range, today), today);
}

/** The URL query that reproduces the period (the default preset adds nothing). */
export function periodQuery(
  period: Period,
  defaultRange: RangePreset = DEFAULT_RANGE,
): Record<string, string> {
  if (period.range === "custom") return { from: period.from, to: period.to };
  return period.range === defaultRange ? {} : { range: period.range };
}

/** The start date of the bucket a date falls in: the day, its Monday, or the 1st of its month. */
export function bucketStart(date: string, grain: Grain): string {
  if (grain === "day") return date;
  if (grain === "month") return `${date.slice(0, 7)}-01`;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 Sunday
  return addDays(date, -((weekday + 6) % 7));
}

/** Every bucket start from `from` to `to`, in order, so a chart shows empty days as zero. */
export function bucketStarts(from: string, to: string, grain: Grain): string[] {
  const starts: string[] = [];
  let current = bucketStart(from, grain);
  while (current <= to) {
    starts.push(current);
    if (grain === "day") current = addDays(current, 1);
    else if (grain === "week") current = addDays(current, 7);
    else {
      const [y, m] = current.split("-").map(Number);
      current = new Date(Date.UTC(y!, m!, 1)).toISOString().slice(0, 10);
    }
  }
  return starts;
}

const dayLabel = new Intl.DateTimeFormat("en", { timeZone: "UTC", day: "numeric", month: "short" });
const monthLabel = new Intl.DateTimeFormat("en", {
  timeZone: "UTC",
  month: "short",
  year: "numeric",
});

/** A bucket's axis label: "Dec 22", "Dec 21" (the week's Monday), or "Dec 2026". */
export function bucketLabel(bucket: string, grain: Grain): string {
  const date = new Date(`${bucket}T12:00:00Z`);
  return grain === "month" ? monthLabel.format(date) : dayLabel.format(date);
}
