import type { AppLocale } from "@/i18n/routing";

// Spec 0018 AC-12: the optional Arabic trip text and destination names (migration `arabic_content`).
// Arabic pages show each Arabic field when it is set, else its English field, one field at a time;
// English pages never show Arabic fields. Every result carries the language of the text it holds, so
// the page can mark it with `lang` and `dir="auto"` (English content inside an Arabic page is marked
// `lang="en"`, as it was before Arabic text existed).

export type ContentLang = "ar" | "en";
export type LocalizedText = { text: string; lang: ContentLang };

/** The Arabic form on Arabic pages when set, else the English one. */
export function localized(
  english: string,
  arabic: string | null | undefined,
  locale: AppLocale,
): LocalizedText {
  return locale === "ar" && arabic ? { text: arabic, lang: "ar" } : { text: english, lang: "en" };
}

/** As `localized`, for an optional field: null when the page has no text in either form. */
export function localizedOptional(
  english: string | null | undefined,
  arabic: string | null | undefined,
  locale: AppLocale,
): LocalizedText | null {
  if (locale === "ar" && arabic) return { text: arabic, lang: "ar" };
  return english ? { text: english, lang: "en" } : null;
}

type TripTextSource =
  | {
      title: string;
      title_ar?: string | null;
      summary?: string | null;
      summary_ar?: string | null;
      description?: string | null;
      description_ar?: string | null;
    }
  | { title: string; titleAr?: string | null; summary?: string | null; summaryAr?: string | null };

export type TripText = {
  title: LocalizedText;
  summary: LocalizedText | null;
  description: LocalizedText | null;
};

/** A trip's title, summary, and description for the page's language (trip page or listing row). */
export function tripText(trip: TripTextSource, locale: AppLocale): TripText {
  if ("titleAr" in trip || "summaryAr" in trip) {
    return {
      title: localized(trip.title, trip.titleAr, locale),
      summary: localizedOptional(trip.summary, trip.summaryAr, locale),
      description: null,
    };
  }
  const row = trip as Extract<TripTextSource, { title_ar?: string | null }>;
  return {
    title: localized(row.title, row.title_ar, locale),
    summary: localizedOptional(row.summary, row.summary_ar, locale),
    description: localizedOptional(row.description, row.description_ar, locale),
  };
}

/** A destination's name for the page's language (listing rows use `nameAr`, page rows `name_ar`). */
export function destinationName(
  destination: { name: string; nameAr?: string | null; name_ar?: string | null },
  locale: AppLocale,
): LocalizedText {
  return localized(destination.name, destination.nameAr ?? destination.name_ar, locale);
}
