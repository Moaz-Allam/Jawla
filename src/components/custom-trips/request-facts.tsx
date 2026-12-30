import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import type { CustomRequest, Named } from "@/lib/custom-trips/queries";
import { formatTripDate } from "@/lib/departures/time";
import { formatUnits, isDisplayCurrency, unitsToEgp } from "@/lib/fx/convert";
import { loadFreshRates } from "@/lib/fx/display";
import { formatNumber, localeTag } from "@/lib/trips/format";
import { tripWords } from "@/lib/trips/standard/words";

// Spec 0033 AC-7: everything a request asks for, read the same way by its customer and by the agencies
// that received it. The customer's own words are shown escaped (rule 11) and, like the rest of the
// request (the ages of children, the budget), masked in replays.

export async function RequestFacts({
  request,
  locale,
  budgetInEgp = false,
}: {
  request: CustomRequest;
  locale: AppLocale;
  /** Agencies price in EGP, so they also read the budget in it while rates are fresh. */
  budgetInEgp?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "customTrips" });
  const summary = await getTranslations({ locale, namespace: "checkout.summary" });
  const words = await tripWords(locale);
  const number = (value: number) => formatNumber(value, locale);
  const list = (items: string[]) =>
    new Intl.ListFormat(localeTag(locale), { style: "long", type: "conjunction" }).format(items);
  const ages = [...request.childAges].sort((a, b) => a - b);
  const children = ages.length;

  return (
    <div data-ph-mask className="ph-no-capture flex flex-col gap-5">
      <dl className="grid grid-cols-1 gap-4 text-body sm:grid-cols-2">
        <Fact label={t("facts.date")}>
          <time dateTime={request.tripDate} className="font-semibold">
            {formatTripDate(request.tripDate, locale)}
          </time>
          {request.flexible && (
            <span className="block text-small text-ink-muted">
              {t("facts.flexible", { days: number(platform.customTrips.flexibleDays) })}
            </span>
          )}
        </Fact>
        <Fact label={t("facts.length")}>
          {request.nights === 0
            ? t("form.sameDay")
            : t("form.nights", { count: request.nights, number: number(request.nights) })}
        </Fact>
        <Fact label={t("facts.city")}>{words(`lists.cities.${request.city}`)}</Fact>
        <Fact label={t("facts.places")}>
          {request.places.length > 0 ? <Names items={request.places} /> : t("facts.anyPlace")}
        </Fact>
        <Fact label={t("facts.who")}>
          {t(`group.${request.groupType}`)}
          <span className="block text-small text-ink-muted">
            {summary("adults", { count: request.adults, number: number(request.adults) })}
            {children > 0 && (
              <>
                {" · "}
                {summary("children", { count: children, number: number(children) })}
                {" · "}
                {t("facts.ages", { count: children, ages: list(ages.map(number)) })}
              </>
            )}
          </span>
        </Fact>
        {request.stay && (
          <Fact label={t("facts.stay")}>{words(`lists.stays.${request.stay}.label`)}</Fact>
        )}
        {request.budget && (
          <Fact label={t("facts.budget")}>
            <Budget budget={request.budget} locale={locale} inEgp={budgetInEgp} />
          </Fact>
        )}
      </dl>
      {request.activities.length > 0 && (
        <Chips label={t("facts.activities")}>
          {request.activities.map((activity) => (
            <Chip key={activity.id}>
              <span lang={activity.lang}>{activity.name}</span>
            </Chip>
          ))}
        </Chips>
      )}
      {request.ownActivities.length > 0 && (
        <Chips label={t("facts.own")}>
          {request.ownActivities.map((activity) => (
            <Chip key={activity}>
              <span dir="auto" className="break-words">
                {activity}
              </span>
            </Chip>
          ))}
        </Chips>
      )}
    </div>
  );
}

async function Budget({
  budget,
  locale,
  inEgp,
}: {
  budget: { amount: number; currency: string };
  locale: AppLocale;
  inEgp: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "customTrips.facts" });
  const currency = isDisplayCurrency(budget.currency) ? budget.currency : platform.currency;
  // Value sourcing: with rates older than 3 days, only the customer's own figure.
  const rate =
    inEgp && currency !== platform.currency ? (await loadFreshRates())[currency] : undefined;
  return (
    <>
      <span dir="ltr">{formatUnits(budget.amount, currency, locale)}</span>
      {rate && (
        <span className="block text-small text-ink-muted">
          {t("aboutEgp", {
            amount: formatUnits(unitsToEgp(budget.amount, rate.rateE10), platform.currency, locale),
          })}
        </span>
      )}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-small text-ink-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

/** Names joined with a dot, each marked with its own language. */
export function Names({ items }: { items: Named[] }) {
  return items.map((item, index) => (
    <span key={item.id}>
      {index > 0 && " · "}
      <span lang={item.lang}>{item.name}</span>
    </span>
  ));
}

function Chips({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-small text-ink-muted">{label}</p>
      <ul className="flex flex-wrap gap-2">{children}</ul>
    </div>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <li className="max-w-full rounded-field bg-primary/5 px-3 py-1.5 text-small text-ink">
      {children}
    </li>
  );
}
