import { createTranslator } from "next-intl";
import type { AppLocale } from "@/i18n/routing";
import type { Words } from "./compose";

// The words of the standard trip form and page (spec 0031) live in files of their own: they are far
// larger than any page needs, and `NextIntlClientProvider` sends the main messages to every visitor.

export type TripFormMessages = typeof import("../../../../messages/trip-form.en.json");

export async function tripFormMessages(locale: AppLocale): Promise<TripFormMessages> {
  return locale === "ar"
    ? ((await import("../../../../messages/trip-form.ar.json")).default as TripFormMessages)
    : (await import("../../../../messages/trip-form.en.json")).default;
}

/** A translator over one language's words. A missing word is a bug, so it throws. */
export function wordsOver(messages: TripFormMessages, locale: AppLocale): Words {
  const t = createTranslator({
    locale,
    messages: messages as unknown as Record<string, never>,
    onError: (error) => {
      throw error;
    },
  });
  return t as unknown as Words;
}

export async function tripWords(locale: AppLocale): Promise<Words> {
  return wordsOver(await tripFormMessages(locale), locale);
}

/**
 * Spec 0035: a departure city's name, from its code (`lists.cities`). A code the list no longer has is
 * shown as it is stored rather than not at all.
 */
export async function cityName(code: string, locale: AppLocale): Promise<string> {
  const messages = await tripFormMessages(locale);
  const cities = messages.lists.cities as Record<string, string>;
  return Object.hasOwn(cities, code) ? cities[code]! : code;
}
