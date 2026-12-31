// Spec 0034: what a public trip sells beside its price, and what a booking bought. The database
// prices both (`private.trip_add_ons`, `api.checkout_set_add_ons`, rule 2); this file reads them and
// mirrors the arithmetic for the checkout's live total only. Integer piasters. Unit tested.

import { unitsToEgp } from "@/lib/fx/convert";
import { promoDiscount } from "@/lib/promo/discount";
import { PRICE_CURRENCIES, type PriceCurrency } from "@/lib/trips/standard/lists";

/** An add-on as a live trip page offers it, in both languages, with its two prices per traveler. */
export type OfferedAddOn = {
  key: string;
  text: string;
  textAr: string;
  /** In piasters: a price in dollars or euros at today's rate (spec 0039), 0 while it has none. */
  egpPiasters: number;
  foreignPiasters: number;
  /** Spec 0035: every booking has it, for each traveler; the checkout shows it ticked. */
  required: boolean;
  /** Spec 0039: the prices as the agency wrote them, in whole units of their currency. */
  amount: number;
  currency: PriceCurrency;
  foreignAmount: number;
  foreignCurrency: PriceCurrency;
  /** False while a price in dollars or euros has no current exchange rate: it cannot be bought then. */
  priced: boolean;
};

/**
 * Spec 0039: today's rates for the currencies an activity may be priced in, as stored for the display
 * currency (`fx_rates`, units per 1 EGP times 10^10); only current ones (`ratesFresh`).
 */
export type PriceRates = Partial<Record<Exclude<PriceCurrency, "EGP">, bigint>>;

/**
 * Whole units of a price's currency in piasters, as `private.price_piasters` computes them: whole EGP,
 * rounded half up. Null when it is in dollars or euros and there is no current rate.
 */
export function pricePiasters(
  amount: number,
  currency: PriceCurrency,
  rates: PriceRates,
): number | null {
  if (currency === "EGP") return amount * 100;
  const rate = rates[currency];
  if (!rate) return null;
  const egp = unitsToEgp(amount, rate);
  // As the database: a price past a million pounds is no price.
  return egp >= 1 && egp <= 1_000_000 ? egp * 100 : null;
}

function priceCurrency(value: unknown): PriceCurrency {
  return (PRICE_CURRENCIES as readonly unknown[]).includes(value)
    ? (value as PriceCurrency)
    : "EGP";
}

/** An add-on a booking bought: its words and both its prices per traveler, fixed when it was chosen. */
export type BoughtAddOn = {
  key: string;
  label: string;
  labelAr: string;
  egpPiasters: number;
  foreignPiasters: number;
};

/** Whether a nationality pays the Egyptian price (owner 2026-12-30: each traveler's own). */
export function paysEgyptian(nationality: string | null | undefined): boolean {
  return nationality === "EG";
}

const KEY = /^\d{1,2}:[a-z0-9_]{1,60}$/;

/**
 * The add-ons of a live page: `en` and `ar` are `page.en.addOns` and `page.ar.addOns`, as stored, priced
 * in pounds at `rates` (spec 0039).
 */
export function offeredAddOns(en: unknown, ar: unknown, rates: PriceRates = {}): OfferedAddOn[] {
  if (!Array.isArray(en)) return [];
  const arabic = new Map<string, string>();
  for (const item of Array.isArray(ar) ? ar : []) {
    if (item && typeof item.key === "string" && typeof item.text === "string") {
      arabic.set(item.key, item.text);
    }
  }
  return en.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (
      typeof row.key !== "string" ||
      !KEY.test(row.key) ||
      typeof row.text !== "string" ||
      !Number.isInteger(row.egp) ||
      !Number.isInteger(row.foreignEgp)
    ) {
      return [];
    }
    const currency = priceCurrency(row.currency);
    const foreignCurrency = priceCurrency(row.foreignCurrency);
    const egp = pricePiasters(row.egp as number, currency, rates);
    const foreign = pricePiasters(row.foreignEgp as number, foreignCurrency, rates);
    return [
      {
        key: row.key,
        text: row.text,
        textAr: arabic.get(row.key) ?? row.text,
        egpPiasters: egp ?? 0,
        foreignPiasters: foreign ?? 0,
        required: row.required === true,
        amount: row.egp as number,
        currency,
        foreignAmount: row.foreignEgp as number,
        foreignCurrency,
        priced: egp !== null && foreign !== null,
      },
    ];
  });
}

/**
 * Spec 0035 gap 3 (owner, 2026-12-31: "1"): what every traveler pays, per person, for the activities
 * every booking has. `low` uses each activity's lower price (the Egyptian one), so a card's "From"
 * price is what the cheapest booking pays; `high` the higher. Integer piasters.
 */
export function requiredPerTraveler(addOns: readonly OfferedAddOn[]): {
  low: number;
  high: number;
} {
  let low = 0;
  let high = 0;
  for (const addOn of addOns) {
    if (!addOn.required || !addOn.priced) continue;
    low += Math.min(addOn.egpPiasters, addOn.foreignPiasters);
    high += Math.max(addOn.egpPiasters, addOn.foreignPiasters);
  }
  return { low, high };
}

/** What a booking bought, from its snapshot. Anything malformed is left out, never guessed. */
export function boughtAddOns(value: unknown): BoughtAddOn[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (
      typeof row.key !== "string" ||
      typeof row.label !== "string" ||
      typeof row.label_ar !== "string" ||
      !Number.isInteger(row.egp_piasters) ||
      !Number.isInteger(row.foreign_piasters)
    ) {
      return [];
    }
    return [
      {
        key: row.key,
        label: row.label,
        labelAr: row.label_ar,
        egpPiasters: row.egp_piasters as number,
        foreignPiasters: row.foreign_piasters as number,
      },
    ];
  });
}

/**
 * Whether an add-on costs Egyptians and everyone else differently, so each traveler's nationality counts.
 * Spec 0039: two prices in different currencies are two prices, as the database counts them.
 */
export function hasTwoPrices(addOn: {
  egpPiasters: number;
  foreignPiasters: number;
  currency?: PriceCurrency;
  foreignCurrency?: PriceCurrency;
  amount?: number;
  foreignAmount?: number;
}): boolean {
  if (addOn.currency !== undefined && addOn.foreignCurrency !== undefined) {
    return addOn.currency !== addOn.foreignCurrency || addOn.amount !== addOn.foreignAmount;
  }
  return addOn.egpPiasters !== addOn.foreignPiasters;
}

/**
 * The total the checkout shows before Pay, as `api.checkout_set_add_ons` will compute it: the seats,
 * the chosen add-ons for each traveler at the price for their own nationality, less the promo code's
 * discount on that subtotal. `nationalities` holds one entry per traveler (null: not given yet). The
 * total is null while a chosen add-on has two prices and a traveler has no nationality yet: the
 * checkout then asks for it before it shows a total (owner 2026-12-30).
 */
export function checkoutTotal(input: {
  seatsPiasters: number;
  nationalities: readonly (string | null | undefined)[];
  offered: OfferedAddOn[];
  chosen: readonly string[];
  promo: { percent: number; maxDiscountPiasters: number | null } | null;
}): { addOnsPiasters: number; discountPiasters: number; totalPiasters: number } | null {
  const chosen = new Set(input.chosen);
  // Spec 0035: an activity every traveler has is bought whatever is ticked, as the database does.
  const picked = input.offered.filter((addOn) => addOn.required || chosen.has(addOn.key));
  const unknown = input.nationalities.some((nationality) => !nationality);
  if (unknown && picked.some(hasTwoPrices)) return null;
  // Spec 0039: a price in dollars or euros with no current rate has no total yet.
  if (picked.some((addOn) => !addOn.priced)) return null;
  const egyptians = input.nationalities.filter(paysEgyptian).length;
  const others = input.nationalities.length - egyptians;
  const addOnsPiasters = picked.reduce(
    (sum, addOn) => sum + egyptians * addOn.egpPiasters + others * addOn.foreignPiasters,
    0,
  );
  const subtotal = input.seatsPiasters + addOnsPiasters;
  const discountPiasters = input.promo
    ? promoDiscount(subtotal, input.promo.percent, input.promo.maxDiscountPiasters)
    : 0;
  return { addOnsPiasters, discountPiasters, totalPiasters: subtotal - discountPiasters };
}
