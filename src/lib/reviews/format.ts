import type { AppLocale } from "@/i18n/routing";
import { localeTag } from "@/lib/trips/format";

/** Today in Egypt ("2026-12-11"): the team gets at most one edit or reply alert a day per review. */
export function cairoDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now);
}

/** Spec 0022: an average as "4.7" (always one decimal), in the page's digits. */
export function formatRating(value: number, locale: AppLocale): string {
  return new Intl.NumberFormat(localeTag(locale), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}
