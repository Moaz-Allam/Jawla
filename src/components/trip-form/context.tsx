"use client";

import { createContext, type ReactNode, useContext } from "react";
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
  /**
   * Spec 0034: the live trip's dates box, drawn in the Pricing step. Missing on a trip that is not live
   * yet (the step plans its dates instead) and on an offer.
   */
  datesPanel?: ReactNode;
  /** Spec 0034: what Leal said of each typed activity, by its key (`typedKey`). */
  typedReviews?: Record<string, "pending" | "approved" | "declined">;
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
