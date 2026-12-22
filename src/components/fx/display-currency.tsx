"use client";

import { useLocale, useTranslations } from "next-intl";
import { createContext, type ReactNode, use, useSyncExternalStore } from "react";
import type { AppLocale } from "@/i18n/routing";
import {
  type ChosenCurrency,
  convertPiasters,
  type DisplayCurrency,
  formatUnits,
  parseChosenCurrency,
  ratesFresh,
} from "@/lib/fx/convert";
import { parseCookieHeader } from "@/lib/auth/session-cookie";
import { localeTag } from "@/lib/trips/format";

// Spec 0005 slice 06b (AC-20 to AC-25), drawn in the browser since 2026-12-17 (owner: Vercel CPU).
// Customer pages are cached, so the server never reads the visitor's currency cookie to draw them:
// the page carries the fresh rates (the same for everyone), and the browser reads the chosen code
// from the cookie and draws the estimate. The server and the first browser render show EGP only; the
// estimate appears right after hydration. EGP is always the price shown and charged.

export type ClientRate = { rateE10: string; updatedAt: string };
export type ClientRates = Partial<Record<DisplayCurrency, ClientRate>>;

type Context = { cookieName: string; rates: ClientRates };
const DisplayCurrencyContext = createContext<Context | null>(null);

export function DisplayCurrencyProvider({
  cookieName,
  rates,
  children,
}: Context & { children: ReactNode }) {
  return <DisplayCurrencyContext value={{ cookieName, rates }}>{children}</DisplayCurrencyContext>;
}

// The picker announces a choice at once (its server action then stores the cookie and comes back).
let announced: ChosenCurrency | null = null;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    listeners.delete(onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/**
 * Called by the currency window when a card is tapped: draws the new estimates at once and stores
 * the cookie right away (same name and attributes as `setCurrencyCookie`), so a reload or a link
 * followed before the action answers keeps the choice. The action stores it again and saves it on a
 * signed in tourist's account.
 */
export function announceDisplayCurrency(code: string, cookieName: string): void {
  announced = parseChosenCurrency(code);
  const secure = cookieName.startsWith("__Host-") || window.location.protocol === "https:";
  document.cookie = `${cookieName}=${announced}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure ? "; Secure" : ""}`;
  for (const listener of listeners) listener();
}

export type ClientDisplay = {
  chosen: ChosenCurrency;
  /** Stores and shows a new choice (the currency window's cards). */
  choose: (code: string) => void;
  /** Set only for a non EGP choice with a fresh rate (AC-21). */
  estimate: { currency: DisplayCurrency; rateE10: bigint; updatedAt: string } | null;
  /** A non EGP choice whose rate is missing or stale: EGP only (AC-23). */
  unavailable: boolean;
  /** Any fresh rate's update time, for the window's note. */
  updatedAt: string | null;
};

export function useDisplayCurrency(): ClientDisplay {
  const context = use(DisplayCurrencyContext);
  const chosen = useSyncExternalStore(
    subscribe,
    () =>
      announced ??
      parseChosenCurrency(
        context ? parseCookieHeader(document.cookie).get(context.cookieName) : undefined,
      ),
    (): ChosenCurrency => "EGP",
  );
  const rates = context?.rates ?? {};
  // AC-23 on a cached page: the rates it carries were fresh when it was built, and one that has
  // since passed the age limit is dropped here too (the server drops it at the next rebuild).
  const carried = chosen === "EGP" ? undefined : rates[chosen];
  const rate = carried && ratesFresh(carried.updatedAt) ? carried : undefined;
  const estimate = rate
    ? {
        currency: chosen as DisplayCurrency,
        rateE10: BigInt(rate.rateE10),
        updatedAt: rate.updatedAt,
      }
    : null;
  const any = Object.values(rates)[0];
  const cookieName = context?.cookieName ?? null;
  return {
    chosen,
    choose: (code) => {
      if (cookieName) announceDisplayCurrency(code, cookieName);
    },
    estimate,
    unavailable: chosen !== "EGP" && estimate === null,
    updatedAt: estimate?.updatedAt ?? any?.updatedAt ?? null,
  };
}

/** "about USD 29" (or "under USD 1"), or null when no estimate applies (AC-21, AC-23). */
export function useEstimateText(piasters: number | null): string | null {
  const { estimate } = useDisplayCurrency();
  const locale = useLocale() as AppLocale;
  const t = useTranslations("fx");
  if (!estimate || piasters === null) return null;
  const amount = convertPiasters(piasters, estimate.rateE10);
  return amount < 1
    ? t("under", { amount: formatUnits(1, estimate.currency, locale) })
    : t("about", { amount: formatUnits(amount, estimate.currency, locale) });
}

/** The estimate line under an EGP price, or nothing. */
export function PriceEstimate({
  piasters,
  className = "text-small text-ink-muted",
}: {
  piasters: number | null;
  className?: string;
}) {
  const text = useEstimateText(piasters);
  if (!text) return null;
  return (
    <p className={className} dir="auto">
      {text}
    </p>
  );
}

/** The rates' feed update time as an Egypt date in the page language. */
export function ratesDate(updatedAt: string, locale: AppLocale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    dateStyle: "medium",
    timeZone: "Africa/Cairo",
  }).format(new Date(updatedAt));
}

/** AC-25: the credit link the feed's terms require. */
export function RatesCredit() {
  const t = useTranslations("fx");
  return (
    <a
      href="https://www.exchangerate-api.com"
      target="_blank"
      rel="noopener"
      className="font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      {t("credit")}
    </a>
  );
}

/** AC-25: one note per page wherever an estimate shows; nothing when estimates are off. */
export function RatesNote({ className = "text-small text-ink-muted" }: { className?: string }) {
  const { estimate } = useDisplayCurrency();
  const locale = useLocale() as AppLocale;
  const t = useTranslations("fx");
  if (!estimate) return null;
  return (
    <p className={className}>
      {t("note", { date: ratesDate(estimate.updatedAt, locale) })} <RatesCredit />
    </p>
  );
}

/** The currency window's footer: the estimates note and credit, or the unavailable notice. */
export function CurrencyWindowNote() {
  const { unavailable, updatedAt } = useDisplayCurrency();
  const locale = useLocale() as AppLocale;
  const t = useTranslations("fx");
  if (unavailable) return <p>{t("unavailable")}</p>;
  return (
    <p>
      {updatedAt ? t("note", { date: ratesDate(updatedAt, locale) }) : t("window.payInEgp")}{" "}
      {updatedAt && <RatesCredit />}
    </p>
  );
}
