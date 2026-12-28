import type { AppLocale } from "@/i18n/routing";
import { formatEgp, formatNumber } from "./format";
import type { ExtraCost } from "./schemas";

// Trip wording shared by the trip page and the comparison page (spec 0008 AC-5), so the two can never
// say different things about the same trip. Pure: each returns formatted values and the message key
// (under the `trip` namespace) the page translates.

export type PriceFields = {
  price_per_person_piasters: number | null;
  child_price_per_person_piasters: number | null;
  child_max_age: number | null;
};

export type PriceView = {
  /** The adult price in EGP, or null when the trip has none (`price.missing`). */
  price: string | null;
  /** `price.perAdult` when a child price exists (spec 0004 AC-8), else `price.perPerson`. */
  perUnitKey: "price.perAdult" | "price.perPerson";
  /** Values for `price.childLine`, or null. */
  child: { price: string; age: string } | null;
};

export function priceView(trip: PriceFields, locale: AppLocale): PriceView {
  const child =
    trip.child_price_per_person_piasters === null || trip.child_max_age === null
      ? null
      : {
          price: formatEgp(trip.child_price_per_person_piasters, locale),
          age: formatNumber(trip.child_max_age, locale),
        };
  return {
    price:
      trip.price_per_person_piasters === null
        ? null
        : formatEgp(trip.price_per_person_piasters, locale),
    perUnitKey: child ? "price.perAdult" : "price.perPerson",
    child,
  };
}

export type ExtraCostMessage =
  | { key: "extraCosts.varies" }
  | { key: "extraCosts.perPerson" | "extraCosts.perBooking"; values: { amount: string } };

/** An extra cost's amount as the trip page words it: "EGP 200 per person", or "Varies". */
export function extraCostMessage(cost: ExtraCost, locale: AppLocale): ExtraCostMessage {
  if (cost.amount_piasters === undefined) return { key: "extraCosts.varies" };
  return {
    key: cost.per === "person" ? "extraCosts.perPerson" : "extraCosts.perBooking",
    values: { amount: formatEgp(cost.amount_piasters, locale) },
  };
}

/**
 * A cost's name on a page in `locale`, as the props of its element: the Arabic one where the trip has
 * it (spec 0031), else the agency's English words, marked as English.
 */
export function costName(
  cost: { label: string; label_ar?: string | null },
  locale: AppLocale,
): { children: string; lang?: "en"; dir?: "auto" } {
  if (locale === "ar" && cost.label_ar) return { children: cost.label_ar };
  return { children: cost.label, lang: "en", dir: "auto" };
}

/** The cancellation lines every trip shows, in order (`cancellation.<rule>` with the hours). */
export const CANCELLATION_RULES = ["free", "late", "agency"] as const;
