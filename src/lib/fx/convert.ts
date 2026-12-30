import { platform } from "@/config/platform";
import { type AppLocale } from "@/i18n/routing";
import { localeTag } from "@/lib/trips/format";

// Display currency maths (spec 0005 slice 06b, AC-21, AC-23, AC-24). Pure and safe on both sides.
// Rates are integers: units of the currency per 1 EGP times 10^10, so nothing is multiplied as a
// float. Amounts are whole units rounded half up, by BigInt arithmetic.

export type DisplayCurrency = (typeof platform.displayCurrencies)[number];
export type ChosenCurrency = "EGP" | DisplayCurrency;

export const RATE_SCALE = 10_000_000_000n;
/** piasters → units: price / 100 × rate / 10^10, so the divisor is 10^12; half of it rounds up. */
const DIVISOR = 1_000_000_000_000n;
const HALF = 500_000_000_000n;

export function isDisplayCurrency(value: unknown): value is DisplayCurrency {
  return (
    typeof value === "string" && (platform.displayCurrencies as readonly string[]).includes(value)
  );
}

/** A cookie or form value: a configured display currency, else EGP (AC-20). */
export function parseChosenCurrency(value: unknown): ChosenCurrency {
  return isDisplayCurrency(value) ? value : "EGP";
}

/** AC-21: the whole units shown for a price, round half up: floor((p × r + 5×10^11) / 10^12). */
export function convertPiasters(piasters: number, rateE10: bigint): number {
  if (!Number.isSafeInteger(piasters))
    throw new RangeError("convertPiasters needs whole piasters.");
  return Number((BigInt(piasters) * rateE10 + HALF) / DIVISOR);
}

function ceilDiv(numerator: bigint, divisor: bigint): bigint {
  if (numerator <= 0n) return -(-numerator / divisor);
  return (numerator + divisor - 1n) / divisor;
}

/**
 * AC-24: whole unit bounds typed in a display currency, as inclusive piaster bounds, so a trip is in
 * range exactly when its rounded amount (`convertPiasters`) is: lowest `ceil((min × 10^12 − 5×10^11)
 * / r)`, highest `ceil(((max + 1) × 10^12 − 5×10^11) / r) − 1`.
 */
export function piasterBounds(
  min: number | null,
  max: number | null,
  rateE10: bigint,
): { min: number | null; max: number | null } {
  return {
    min: min === null ? null : Math.max(0, Number(ceilDiv(BigInt(min) * DIVISOR - HALF, rateE10))),
    max: max === null ? null : Number(ceilDiv((BigInt(max) + 1n) * DIVISOR - HALF, rateE10) - 1n),
  };
}

/** Whole units of a currency as whole EGP, rounded half up: a customer's budget (spec 0032). */
export function unitsToEgp(units: number, rateE10: bigint): number {
  if (!Number.isSafeInteger(units)) throw new RangeError("unitsToEgp needs whole units.");
  return Number((BigInt(units) * RATE_SCALE + rateE10 / 2n) / rateE10);
}

/** AC-23: rates count only while the feed's last update is at most `ratesMaxAgeDays` old. */
export function ratesFresh(
  sourceUpdatedAt: string,
  now: Date = new Date(),
  maxAgeDays: number = platform.ratesMaxAgeDays,
): boolean {
  const updated = Date.parse(sourceUpdatedAt);
  return Number.isFinite(updated) && now.getTime() - updated <= maxAgeDays * 86_400_000;
}

/** "USD 29" for the page language, currency as its code, Western digits (AC-21). */
export function formatUnits(amount: number, currency: ChosenCurrency, locale: AppLocale): string {
  return new Intl.NumberFormat(localeTag(locale), {
    style: "currency",
    currency,
    currencyDisplay: "code",
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(amount);
}
