import { getTranslations } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";
import { convertPiasters, formatUnits } from "@/lib/fx/convert";
import { displayContext } from "@/lib/fx/display";
import { localeTag } from "@/lib/trips/format";

// Spec 0005 slice 06b, AC-21, AC-25: the estimate line under an EGP price, and the one note per page
// that says it is an estimate, you pay in EGP, when rates were updated, and who supplies them.

/** "about USD 29" (or "under USD 1") for a price, or null when no estimate applies (AC-21, AC-23). */
export async function estimateText(piasters: number, locale: AppLocale): Promise<string | null> {
  const { estimate } = await displayContext();
  if (!estimate) return null;
  const t = await getTranslations({ locale, namespace: "fx" });
  const amount = convertPiasters(piasters, estimate.rateE10);
  return amount < 1
    ? t("under", { amount: formatUnits(1, estimate.currency, locale) })
    : t("about", { amount: formatUnits(amount, estimate.currency, locale) });
}

export async function PriceEstimate({
  piasters,
  locale,
  className = "text-small text-ink-muted",
}: {
  piasters: number;
  locale: AppLocale;
  className?: string;
}) {
  const text = await estimateText(piasters, locale);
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
export async function RatesCredit({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "fx" });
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
export async function RatesNote({ locale }: { locale: AppLocale }) {
  const { estimate } = await displayContext();
  if (!estimate) return null;
  const t = await getTranslations({ locale, namespace: "fx" });
  return (
    <p className="text-small text-ink-muted">
      {t("note", { date: ratesDate(estimate.updatedAt, locale) })} <RatesCredit locale={locale} />
    </p>
  );
}
