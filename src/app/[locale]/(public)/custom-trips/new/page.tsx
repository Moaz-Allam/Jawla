import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequestForm } from "@/components/custom-trips/request-form";
import { currencyOptions } from "@/components/fx/currency-picker";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { addDays } from "@/lib/admin/analytics/period";
import { requireCustomTripsPage } from "@/lib/custom-trips/page";
import { loadMyCustomRequest, loadRequestOptions } from "@/lib/custom-trips/queries";
import { cairoToday } from "@/lib/departures/time";
import { displayContext } from "@/lib/fx/display";
import { CITIES, STAYS } from "@/lib/trips/standard/lists";
import { tripWords } from "@/lib/trips/standard/words";

type Props = { params: Promise<{ locale: string }> };

// Ask for a trip (spec 0032 AC-1 to AC-5). One open request at a time, so with one open this page goes
// to it instead of showing a form that would be refused.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "customTrips.form" });
  return {
    title: t("metaTitle", { brand: brand.name[locale] }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function NewCustomTripPage({ params }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  await requireCustomTripsPage(locale, "/custom-trips/new");
  if (await loadMyCustomRequest(locale)) redirect({ href: "/custom-trips", locale });

  const t = await getTranslations({ locale, namespace: "customTrips.form" });
  const [options, words, { chosen }] = await Promise.all([
    loadRequestOptions(locale),
    tripWords(locale),
    displayContext(),
  ]);
  const currencies = currencyOptions(locale);
  const today = cairoToday();

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
            {t("title")}
          </h1>
          <p className="text-lead text-ink-muted">{t("intro")}</p>
        </div>
        {options.places.length === 0 ? (
          <p className="rounded-card bg-muted p-5 text-body text-ink md:p-8">{t("none")}</p>
        ) : (
          <RequestForm
            locale={locale}
            options={options}
            cities={CITIES.map((city) => ({ value: city, label: words(`lists.cities.${city}`) }))}
            stays={STAYS.map((stay) => ({
              value: stay,
              label: words(`lists.stays.${stay}.label`),
            }))}
            currencies={[...currencies.popular, ...currencies.rest].map(({ code, name }) => ({
              value: code,
              label: `${code} · ${name}`,
            }))}
            currency={chosen}
            firstDate={addDays(today, platform.customTrips.leadDays)}
            lastDate={addDays(today, platform.customTrips.maxDaysAhead)}
          />
        )}
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
