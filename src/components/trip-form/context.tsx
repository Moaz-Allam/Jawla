"use client";

import { createContext, useContext } from "react";
import type { AppLocale } from "@/i18n/routing";
import type { AnswerId, Answers } from "@/lib/trips/standard/answers";
import { minutesText, type Words } from "@/lib/trips/standard/compose";
import type { TripOptions } from "@/lib/trips/standard/lists";

// Everything the parts of the trip form share (spec 0031). `w` reads the form's own words
// (`messages/trip-form.<locale>.json`), which are too large for the messages every page loads.

export type TripFormValue = {
  tripId: string;
  locale: AppLocale;
  options: TripOptions;
  answers: Answers;
  set: <Id extends AnswerId>(id: Id, value: Answers[Id]) => void;
  w: Words;
  /** Only agencies ask for a missing item; an admin adds it to the lists. */
  canAsk: boolean;
};

const TripFormContext = createContext<TripFormValue | null>(null);
export const TripFormProvider = TripFormContext.Provider;

export function useTripForm(): TripFormValue {
  const value = useContext(TripFormContext);
  if (!value) throw new Error("useTripForm is used outside the trip form.");
  return value;
}

/** "2 hours 30 minutes", with the page's own words. */
export function useMinutesText() {
  const { w, locale } = useTripForm();
  return (minutes: number) => minutesText(w, locale, minutes);
}

/** A list item's name in the page's language. */
export function useLabel() {
  const { locale } = useTripForm();
  return (item: { label: string; labelAr: string } | undefined) =>
    item ? (locale === "ar" ? item.labelAr : item.label) : "";
}
