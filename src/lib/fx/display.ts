import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { raiseAlert } from "@/lib/observability/alerts";
import { isDeployment } from "@/lib/site";
import {
  type ChosenCurrency,
  type DisplayCurrency,
  parseChosenCurrency,
  ratesFresh,
} from "./convert";
import type { PriceRates } from "@/lib/bookings/add-ons";
import { readStoredRates, type StoredRates } from "./rates";

// The visitor's display currency for one request (spec 0005 slice 06b, AC-20, AC-21, AC-23): the
// cookie, and the fresh stored rates, read once per request (React `cache()`).

type Env = Record<string, string | undefined>;

/** `leal_currency`, with the `__Host-` prefix on deployments like the booking cookies (AC-20). */
export function currencyCookieName(env: Env = process.env): string {
  return `${isDeployment(env) ? "__Host-" : ""}leal_currency`;
}

export type FreshRate = { currency: DisplayCurrency; rateE10: bigint; updatedAt: string };

export type DisplayContext = {
  /** What the visitor picked (EGP by default). */
  chosen: ChosenCurrency;
  /** The estimate to show under EGP prices: set only for a non EGP choice with a fresh rate. */
  estimate: FreshRate | null;
  /** A non EGP choice whose rate is missing or stale: pages show EGP only (AC-23). */
  unavailable: boolean;
  /** Fresh rates by currency, for the listing's `cur` price filter (AC-24). */
  fresh: Partial<Record<DisplayCurrency, FreshRate>>;
};

/** Fresh rates only; a failed read hides every estimate instead of failing the page. */
export const loadFreshRates = cache(async (): Promise<DisplayContext["fresh"]> => {
  let stored: StoredRates;
  try {
    stored = await readStoredRates();
  } catch (error) {
    raiseAlert(
      "Rates read failed; pages show EGP only",
      {
        message: error instanceof Error ? error.message : "unknown",
      },
      "warning",
    );
    return {};
  }
  const now = new Date();
  const fresh: DisplayContext["fresh"] = {};
  for (const [code, rate] of Object.entries(stored) as [
    DisplayCurrency,
    StoredRates[DisplayCurrency],
  ][]) {
    if (rate && ratesFresh(rate.sourceUpdatedAt, now)) {
      fresh[code] = { currency: code, rateE10: rate.rateE10, updatedAt: rate.sourceUpdatedAt };
    }
  }
  return fresh;
});

export const displayContext = cache(async (): Promise<DisplayContext> => {
  const chosen = parseChosenCurrency((await cookies()).get(currencyCookieName())?.value);
  const fresh = await loadFreshRates();
  const estimate = chosen === "EGP" ? null : (fresh[chosen] ?? null);
  return { chosen, estimate, unavailable: chosen !== "EGP" && estimate === null, fresh };
});

/**
 * Spec 0039: today's rates for an activity priced in dollars or euros, which is charged in pounds at
 * that rate. Only fresh rates; the database applies the same rule (`private.price_piasters`).
 */
export const loadPriceRates = cache(async (): Promise<PriceRates> => {
  const fresh = await loadFreshRates();
  const rates: PriceRates = {};
  if (fresh.USD) rates.USD = fresh.USD.rateE10;
  if (fresh.EUR) rates.EUR = fresh.EUR.rateE10;
  return rates;
});
