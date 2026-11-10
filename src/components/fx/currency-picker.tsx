import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { setDisplayCurrency } from "@/lib/fx/actions";
import type { ChosenCurrency } from "@/lib/fx/convert";
import { displayContext } from "@/lib/fx/display";
import { RatesCredit, ratesDate } from "./price-estimate";
import { ReturnToInput } from "./return-to-input";

// Spec 0005 slice 06b, AC-20, AC-23, AC-25: the header currency picker. A `details` panel with one
// submit button per currency, so it works without JavaScript. Shown on discovery and trip pages only
// (never on checkout, payment return, booking, or staff pages).

const OPTIONS: readonly ChosenCurrency[] = ["EGP", ...platform.displayCurrencies];

export async function CurrencyPicker({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "fx" });
  const { chosen, estimate, unavailable, fresh } = await displayContext();
  const anyFresh = Object.values(fresh)[0];
  const updatedAt = estimate?.updatedAt ?? anyFresh?.updatedAt ?? null;

  return (
    <details className="group relative">
      <summary
        aria-label={t("pickerLabel", { code: chosen })}
        className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-control px-2 text-small font-semibold text-primary hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden"
      >
        {chosen}
      </summary>
      <div className="absolute end-0 top-full z-30 mt-1 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-card bg-surface p-4 shadow-card">
        <p className="text-small text-ink">{t("pickerIntro")}</p>
        <form action={setDisplayCurrency} className="flex flex-col gap-1">
          <input type="hidden" name="locale" value={locale} />
          <Suspense fallback={<input type="hidden" name="returnTo" value="" />}>
            <ReturnToInput />
          </Suspense>
          {OPTIONS.map((code) => (
            <button
              key={code}
              type="submit"
              name="currency"
              value={code}
              aria-pressed={code === chosen}
              className={`flex min-h-11 items-center justify-between rounded-control px-3 text-start text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                code === chosen ? "bg-primary text-surface" : "text-ink hover:bg-bg"
              }`}
            >
              <span>{t(`names.${code}`)}</span>
              <span className="font-semibold">{code}</span>
            </button>
          ))}
        </form>
        {unavailable ? (
          <p className="text-small text-ink-muted">{t("unavailable")}</p>
        ) : (
          updatedAt && (
            <p className="text-small text-ink-muted">
              {t("note", { date: ratesDate(updatedAt, locale) })} <RatesCredit locale={locale} />
            </p>
          )
        )}
      </div>
    </details>
  );
}
