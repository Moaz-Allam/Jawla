import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";

// Number and money display for trip pages (spec 0003 value sourcing). Arabic pages use Western
// digits (owner decision 2026-10-08): one locale tag formats every number on them.

const LOCALE_TAGS: Record<AppLocale, string> = { en: "en", ar: "ar-EG-u-nu-latn" };

export function localeTag(locale: AppLocale): string {
  return LOCALE_TAGS[locale];
}

/** Piasters → whole EGP for the page language, e.g. "EGP 1,500" (no decimals, no "From"). */
export function formatEgp(piasters: number, locale: AppLocale): string {
  return new Intl.NumberFormat(localeTag(locale), {
    style: "currency",
    currency: platform.currency,
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(piasters / 100);
}

export function formatNumber(value: number, locale: AppLocale): string {
  return new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 1 }).format(value);
}

export type DurationFields = {
  duration_hours: number | null;
  duration_days: number | null;
  duration_nights: number | null;
};

/**
 * The duration as an ICU message key and its values. Plural rules pick on the raw numbers; the
 * numbers shown are preformatted, so Arabic pages keep Western digits.
 */
export type DurationMessage =
  | { key: "hours"; values: { count: number; hours: string } }
  | {
      key: "daysNights";
      values: { dayCount: number; days: string; nightCount: number; nights: string };
    };

export function durationMessage(trip: DurationFields, locale: AppLocale): DurationMessage | null {
  if (trip.duration_hours !== null) {
    const hours = Number(trip.duration_hours);
    return { key: "hours", values: { count: hours, hours: formatNumber(hours, locale) } };
  }
  if (trip.duration_days !== null && trip.duration_nights !== null) {
    return {
      key: "daysNights",
      values: {
        dayCount: trip.duration_days,
        days: formatNumber(trip.duration_days, locale),
        nightCount: trip.duration_nights,
        nights: formatNumber(trip.duration_nights, locale),
      },
    };
  }
  return null;
}
