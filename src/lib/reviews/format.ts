import type { AppLocale } from "@/i18n/routing";
import { localeTag } from "@/lib/trips/format";

/** Spec 0022: an average as "4.7" (always one decimal), in the page's digits. */
export function formatRating(value: number, locale: AppLocale): string {
  return new Intl.NumberFormat(localeTag(locale), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}
