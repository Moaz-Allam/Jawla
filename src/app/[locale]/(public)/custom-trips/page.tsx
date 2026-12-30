import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequestFacts } from "@/components/custom-trips/request-facts";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import { type AppLocale, routing } from "@/i18n/routing";
import { cancelCustomRequest, extendCustomRequest } from "@/lib/custom-trips/actions";
import { requireCustomTripsPage } from "@/lib/custom-trips/page";
import { loadMyCustomRequest, type MyCustomRequest } from "@/lib/custom-trips/queries";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { formatNumber } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string }> };

// Custom trips (spec 0032): the customer's open request with what it asks, how many agencies got it, and
// until when it takes offers; or how it works and the way to ask. Their own session only, never indexed.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "customTrips" });
  return {
    title: t("metaTitle", { brand: brand.name[locale] }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function CustomTripsPage({ params }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  await requireCustomTripsPage(locale, "/custom-trips");
  const t = await getTranslations({ locale, namespace: "customTrips" });
  const request = await loadMyCustomRequest(locale);

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
            {t("title")}
          </h1>
          {!request && <p className="text-lead text-ink-muted">{t("intro")}</p>}
        </div>
        {request ? <OpenRequest request={request} locale={locale} /> : <Start locale={locale} />}
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}

async function Start({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "customTrips" });
  const steps = [
    t("how.ask"),
    t("how.offers"),
    t("how.book", {
      brand: brand.name[locale],
      hours: formatNumber(platform.freeCancellationHoursBeforeDeparture, locale),
    }),
  ];
  return (
    <section
      aria-labelledby="custom-trips-how"
      className="flex flex-col gap-6 rounded-card bg-muted p-5 md:p-8"
    >
      <h2 id="custom-trips-how" className="text-h3 font-semibold text-ink">
        {t("how.title")}
      </h2>
      <ol className="flex flex-col gap-4">
        {steps.map((step, index) => (
          <li key={step} className="flex items-start gap-4 text-body text-ink">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-sky font-semibold"
            >
              {formatNumber(index + 1, locale)}
            </span>
            <span className="pt-1.5">{step}</span>
          </li>
        ))}
      </ol>
      <Link href="/custom-trips/new" className={buttonClasses("primary", "w-full sm:w-fit")}>
        {t("start")}
      </Link>
    </section>
  );
}

async function OpenRequest({ request, locale }: { request: MyCustomRequest; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "customTrips" });
  const errorTexts = {
    not_found: t("errors.not_found"),
    not_allowed: t("errors.not_allowed"),
    feature_off: t("errors.feature_off"),
    already_extended: t("errors.already_extended"),
    extend_not_possible: t("errors.extend_not_possible"),
  };
  return (
    <>
      <section
        aria-labelledby="custom-trips-request"
        className="flex flex-col gap-6 rounded-card bg-muted p-5 md:p-8"
      >
        <div className="flex flex-col gap-1">
          <h2 id="custom-trips-request" className="text-h3 font-semibold text-ink">
            {t("request.title")}
          </h2>
          <p className="text-body font-semibold text-success">
            {t("request.sentTo", {
              count: request.agencyCount,
              number: formatNumber(request.agencyCount, locale),
            })}
          </p>
          <p className="text-small text-ink-muted">
            {t("request.openUntil")}{" "}
            <time dateTime={request.closesAt} className="font-semibold text-ink">
              {formatDepartureDateTime(request.closesAt, locale)}
            </time>{" "}
            ({t("request.egyptTime")})
          </p>
        </div>
        <RequestFacts request={request} locale={locale} />
        <div className="flex flex-col gap-3 sm:flex-row">
          {request.canExtend && (
            <ConfirmDialog
              triggerLabel={t("request.extend")}
              title={t("request.extendTitle")}
              confirmLabel={t("request.extendConfirm")}
              cancelLabel={t("request.keep")}
              action={extendCustomRequest}
              fields={{ requestId: request.id }}
              errorText={t("errors.unavailable")}
              errorTexts={errorTexts}
            >
              <p>
                {t("request.extendBody", {
                  days: formatNumber(platform.customTrips.openDays, locale),
                })}
              </p>
            </ConfirmDialog>
          )}
          <ConfirmDialog
            destructive
            triggerLabel={t("request.cancel")}
            title={t("request.cancelTitle")}
            confirmLabel={t("request.cancelConfirm")}
            cancelLabel={t("request.keep")}
            action={cancelCustomRequest}
            fields={{ requestId: request.id }}
            errorText={t("errors.unavailable")}
            errorTexts={errorTexts}
          >
            <p>{t("request.cancelBody")}</p>
          </ConfirmDialog>
        </div>
      </section>
      <section aria-labelledby="custom-trips-offers" className="flex flex-col gap-2">
        <h2 id="custom-trips-offers" className="text-h3 font-semibold text-ink">
          {t("request.offers")}
        </h2>
        <p className="text-body text-ink-muted">{t("request.noOffers")}</p>
      </section>
    </>
  );
}
