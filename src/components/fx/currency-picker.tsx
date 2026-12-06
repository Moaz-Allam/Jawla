import { getTranslations } from "next-intl/server";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import type { ChosenCurrency } from "@/lib/fx/convert";
import { displayContext } from "@/lib/fx/display";
import { localeTag } from "@/lib/trips/format";
import { type CurrencyOption, CurrencyWindow } from "./currency-window";
import { RatesCredit, ratesDate } from "./price-estimate";

// Spec 0005 slice 06b, AC-20, AC-23, AC-25; spec 0016 AC-10, AC-11: the currency picker. The header
// button shows the chosen code and opens the currency window: Popular (EGP, then
// `platform.popularCurrencies`) and All currencies (the rest, by name in the page's language). Names
// come from `Intl.DisplayNames`, so no strings are added. Shown on discovery and trip pages, and on
// Settings (never on checkout, payment return, booking, or staff pages).

const HEADER_TONES = {
  default: "text-ink hover:bg-muted focus-visible:outline-primary",
  light:
    "text-surface hover:bg-surface/15 focus-visible:outline-surface group-data-[stuck]/header:text-ink group-data-[stuck]/header:hover:bg-muted group-data-[stuck]/header:focus-visible:outline-primary",
} as const;

/** EGP and the Popular five first, then the rest sorted by their names in `locale`. */
export function currencyOptions(locale: AppLocale): {
  popular: CurrencyOption[];
  rest: CurrencyOption[];
} {
  const names = new Intl.DisplayNames(localeTag(locale), { type: "currency" });
  const option = (code: ChosenCurrency): CurrencyOption => ({ code, name: names.of(code) ?? code });
  const popularCodes: readonly ChosenCurrency[] = ["EGP", ...platform.popularCurrencies];
  const collator = new Intl.Collator(localeTag(locale));
  return {
    popular: popularCodes.map(option),
    rest: platform.displayCurrencies
      .filter((code) => !popularCodes.includes(code))
      .map(option)
      .sort((a, b) => collator.compare(a.name, b.name)),
  };
}

/**
 * `tone` `light` is for the header over a photo hero (spec 0013); it turns dark once the header sticks.
 * `place` `settings` shows a "Change" button instead of the code (spec 0016 AC-5).
 */
export async function CurrencyPicker({
  locale,
  tone = "default",
  place = "header",
}: {
  locale: AppLocale;
  tone?: "default" | "light";
  place?: "header" | "settings";
}) {
  const t = await getTranslations({ locale, namespace: "fx" });
  const { chosen, estimate, unavailable, fresh } = await displayContext();
  const anyFresh = Object.values(fresh)[0];
  const updatedAt = estimate?.updatedAt ?? anyFresh?.updatedAt ?? null;
  const { popular, rest } = currencyOptions(locale);

  return (
    <CurrencyWindow
      locale={locale}
      chosen={chosen}
      popular={popular}
      rest={rest}
      labels={{
        button: t("window.button", { code: chosen }),
        title: t("window.title"),
        close: t("window.close"),
        popular: t("window.popular"),
        all: t("window.all"),
      }}
      trigger={place === "settings" ? t("window.change") : chosen}
      triggerClassName={
        place === "settings"
          ? "inline-flex min-h-11 items-center justify-center rounded-control border border-primary bg-surface px-5 text-body font-semibold text-primary transition-colors hover:bg-primary hover:text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          : `inline-flex min-h-11 cursor-pointer items-center rounded-control px-3 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${HEADER_TONES[tone]}`
      }
    >
      {unavailable ? (
        <p>{t("unavailable")}</p>
      ) : (
        <p>
          {updatedAt ? t("note", { date: ratesDate(updatedAt, locale) }) : t("window.payInEgp")}{" "}
          {updatedAt && <RatesCredit locale={locale} />}
        </p>
      )}
    </CurrencyWindow>
  );
}
