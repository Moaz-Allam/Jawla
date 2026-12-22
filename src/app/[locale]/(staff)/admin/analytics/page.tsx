import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { BarList, ChartCard } from "@/components/admin/charts/chart-card";
import { formatValue } from "@/components/admin/charts/format";
import { TimeChart } from "@/components/admin/charts/time-chart";
import { KpiSkeleton } from "@/components/admin/kpi-card";
import { PeriodBar } from "@/components/admin/period-bar";
import { buttonClasses } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import {
  CANCELLERS,
  cancelledByGroup,
  concentration,
  countBy,
  type Filters,
  LEAD_TIME_GROUPS,
  leadTimeGroup,
  matches,
  PARTY_GROUPS,
  partyGroup,
  paymentSummary,
  rankBy,
  ratingSummary,
  seatsFilled,
} from "@/lib/admin/analytics/breakdowns";
import { amountChange } from "@/lib/admin/analytics/metrics";
import { bucketLabel, type Period, parsePeriod, periodQuery } from "@/lib/admin/analytics/period";
import {
  bookingDetails,
  departureLoads,
  destinationOptions,
  monthRows,
  paymentFacts,
  repeatCustomers,
  reviewStats,
} from "@/lib/admin/analytics/queries";
import { filterOptions } from "@/lib/admin/operations-queries";
import { requireStaffPage } from "@/lib/auth/session";
import { cairoToday } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Admin dashboard plan, "Analytics": the long view. Month by month over 24 months (with the same
// month a year before), and for the chosen period: lead time, group size, markets, language,
// payments, cancellations, seats filled, ratings, repeat customers, and agency concentration. Filters narrow every part.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEFAULT = "12m" as const;
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const stars = new Intl.NumberFormat("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const money = (piasters: number) => formatValue(piasters, "egp");

function filterQueryOf(filters: Filters): Record<string, string> {
  return Object.fromEntries(
    Object.entries(filters).filter((entry): entry is [string, string] => entry[1] !== null),
  );
}

function uuid(raw: Record<string, string | string[] | undefined>, key: string): string | null {
  const value = raw[key];
  const text = (Array.isArray(value) ? value[0] : value)?.trim().toLowerCase() ?? "";
  return UUID.test(text) ? text : null;
}

function changeText(current: number, previous: number, newText: string): string {
  const change = amountChange(current, previous);
  if (change.kind === "percent") {
    return `${change.value > 0 ? "+" : change.value < 0 ? "−" : ""}${percent.format(Math.abs(change.value))}`;
  }
  return change.kind === "new" ? newText : "—";
}

const regions = new Intl.DisplayNames("en", { type: "region" });

/** A nationality code (ISO 3166 alpha-2) as its country name, else the code itself. */
function country(code: string): string {
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

export default async function AnalyticsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const raw = await searchParams;
  const today = cairoToday();
  const period = parsePeriod(raw, today, DEFAULT);
  const filters: Filters = {
    agency: uuid(raw, "agency"),
    destination: uuid(raw, "destination"),
    trip: uuid(raw, "trip"),
  };
  const filterQuery = Object.fromEntries(
    Object.entries(filters).filter((entry): entry is [string, string] => entry[1] !== null),
  );
  const supabase = await createClient();
  const [options, destinations] = await Promise.all([
    filterOptions(supabase),
    destinationOptions(supabase),
  ]);
  const t = await getTranslations({ locale: "en", namespace: "admin.analytics" });
  const tLoading = await getTranslations({ locale: "en", namespace: "admin.overview" });
  const trips = filters.agency
    ? options.trips.filter((trip) => trip.agencyId === filters.agency)
    : options.trips;
  const filtered = Object.keys(filterQuery).length > 0;

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </header>

      <form
        // Keyed by the filters: Clear is a client side navigation, and the uncontrolled boxes
        // would keep their old values.
        key={JSON.stringify(filterQuery)}
        method="get"
        aria-label={t("filters.label")}
        className="grid gap-4 rounded-card bg-surface p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4"
      >
        {Object.entries(periodQuery(period, DEFAULT)).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <SelectField label={t("filters.agency")} name="agency" defaultValue={filters.agency ?? ""}>
          <option value="">{t("filters.any")}</option>
          {options.agencies.map((agency) => (
            <option key={agency.id} value={agency.id}>
              {agency.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t("filters.destination")}
          name="destination"
          defaultValue={filters.destination ?? ""}
        >
          <option value="">{t("filters.any")}</option>
          {destinations.map((destination) => (
            <option key={destination.id} value={destination.id}>
              {destination.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t("filters.trip")} name="trip" defaultValue={filters.trip ?? ""}>
          <option value="">{t("filters.any")}</option>
          {trips.map((trip) => (
            <option key={trip.id} value={trip.id}>
              {trip.title}
            </option>
          ))}
        </SelectField>
        <div className="flex flex-wrap items-end gap-3">
          <button type="submit" className={buttonClasses("primary")}>
            {t("filters.apply")}
          </button>
          {filtered && (
            <Link
              href={{ pathname: "/admin/analytics", query: periodQuery(period, DEFAULT) }}
              className={buttonClasses("secondary")}
            >
              {t("filters.clear")}
            </Link>
          )}
        </div>
      </form>

      <Suspense fallback={<KpiSkeleton label={tLoading("loading")} />}>
        <Months today={today} filters={filters} />
      </Suspense>

      <section aria-label={tLoading("period.label")} className="flex flex-col gap-4">
        <PeriodBar
          period={period}
          path="/admin/analytics"
          today={today}
          query={filterQuery}
          defaultRange={DEFAULT}
        />
        <Suspense
          fallback={
            <div className="grid gap-4 lg:grid-cols-2">
              <KpiSkeleton label={tLoading("loading")} />
              <KpiSkeleton label={tLoading("loading")} />
            </div>
          }
        >
          <PeriodBreakdowns period={period} filters={filters} />
        </Suspense>
      </section>
    </div>
  );
}

async function Months({ today, filters }: { today: string; filters: Filters }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.analytics.months" });
  const tAnalytics = await getTranslations({ locale: "en", namespace: "admin.analytics" });
  const tCharts = await getTranslations({ locale: "en", namespace: "admin.overview.charts" });
  const all = await monthRows(await createClient(), today, filters);
  const rows = all.slice(-24);
  const byMonth = new Map(all.map((row) => [row.month, row]));
  const shift = (month: string, months: number) => {
    const [yy, mm] = month.split("-").map(Number);
    return new Date(Date.UTC(yy!, mm! - 1 + months, 1)).toISOString().slice(0, 10);
  };
  const hasData = rows.some((row) => row.bookedValue > 0 || row.refunded > 0);
  const series = [
    { key: "value", label: t("bookedValue"), color: "var(--color-chart-1)" },
    { key: "commission", label: t("commissionKept"), color: "var(--color-chart-2)" },
  ];

  return (
    <section aria-labelledby="analytics-months" className="flex flex-col gap-4">
      <div>
        <h2 id="analytics-months" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("title")}
        </h2>
        <p className="text-small text-ink-muted">{t("subtitle")}</p>
        <a
          href={`/admin/analytics/months?${new URLSearchParams(filterQueryOf(filters)).toString()}`}
          download
          className="mt-1 inline-flex min-h-11 items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {tAnalytics("download")}
        </a>
      </div>
      <ChartCard
        id="months-chart"
        title={t("chart")}
        legend={series}
        tableLabel={tCharts("showTable")}
        empty={hasData ? null : t("empty")}
      >
        <TimeChart
          label={t("chart")}
          format="egp"
          series={series}
          data={rows.map((row) => ({
            bucket: row.month,
            label: bucketLabel(row.month, "month"),
            values: { value: row.bookedValue, commission: row.commissionKept },
          }))}
        />
      </ChartCard>
      <div className="overflow-x-auto rounded-card bg-surface shadow-card">
        <table className="w-full min-w-[56rem] text-start text-small">
          <thead className="border-b border-ink-muted/20 text-ink-muted">
            <tr>
              {(
                [
                  "month",
                  "bookedValue",
                  "vsLastMonth",
                  "vsLastYear",
                  "refunded",
                  "commissionKept",
                  "takeRate",
                  "bookings",
                  "travellers",
                ] as const
              ).map((column) => (
                <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                  {t(column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((row) => {
              const lastMonth = byMonth.get(shift(row.month, -1));
              const lastYear = byMonth.get(shift(row.month, -12));
              return (
                <tr key={row.month} className="border-b border-ink-muted/10 last:border-b-0">
                  <th scope="row" className="px-4 py-2 text-start font-semibold whitespace-nowrap">
                    {bucketLabel(row.month, "month")}
                  </th>
                  <td className="px-4 py-2 font-semibold whitespace-nowrap tabular-nums">
                    {money(row.bookedValue)}
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    {lastMonth ? changeText(row.bookedValue, lastMonth.bookedValue, t("new")) : "—"}
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    {lastYear ? changeText(row.bookedValue, lastYear.bookedValue, t("new")) : "—"}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    {money(row.refunded)}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap tabular-nums">
                    {money(row.commissionKept)}
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    {row.takeRate === null ? "—" : percent.format(row.takeRate)}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{row.confirmedBookings}</td>
                  <td className="px-4 py-2 tabular-nums">{row.travellers}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

async function PeriodBreakdowns({ period, filters }: { period: Period; filters: Filters }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.analytics" });
  const tCharts = await getTranslations({ locale: "en", namespace: "admin.overview.charts" });
  const tTop = await getTranslations({ locale: "en", namespace: "admin.overview.top" });
  const supabase = await createClient();
  const [bookings, payments, loads, reviewRows, customers] = await Promise.all([
    bookingDetails(supabase, period.from, period.to),
    paymentFacts(supabase, period.from, period.to),
    departureLoads(supabase, period.from, period.to),
    reviewStats(supabase, period.from, period.to, filters),
    repeatCustomers(supabase, period.from, period.to, filters),
  ]);
  const ratings = ratingSummary(reviewRows);
  const kept = bookings.filter((b) => matches(b, filters));
  const tripIds = new Set(kept.map((b) => b.tripId));
  const bookingIds = new Set(kept.map((b) => b.id));
  const confirmed = kept.filter(
    (b) => b.confirmedDate && b.confirmedDate >= period.from && b.confirmedDate <= period.to,
  );
  const filtering = filters.agency || filters.destination || filters.trip;
  const payment = paymentSummary(
    period,
    filtering ? payments.filter((p) => bookingIds.has(p.bookingId)) : payments,
  );
  const count = (n: number) => t("count", { count: n });
  const lead = countBy(period, kept, LEAD_TIME_GROUPS, leadTimeGroup);
  const party = countBy(period, kept, PARTY_GROUPS, partyGroup);
  const cancelled = countBy(period, kept, CANCELLERS, cancelledByGroup);
  const markets = rankBy(
    period,
    kept,
    (b) => ({
      key: b.nationality ?? "unknown",
      label: b.nationality ? country(b.nationality) : t("markets.unknown"),
    }),
    8,
  );
  const languages = countBy(period, kept, ["en", "ar"] as const, (b) =>
    b.locale === "ar" ? "ar" : "en",
  );
  const agencies = rankBy(period, kept, (b) => ({ key: b.agencyId, label: b.agencyName }), 8);
  const share = concentration(agencies);
  const tripLoads = new Map<string, { title: string; sold: number; allocated: number }>();
  for (const load of loads) {
    if (load.allocated === null) continue;
    if (filtering && !tripIds.has(load.tripId) && filters.trip !== load.tripId) continue;
    const entry = tripLoads.get(load.tripId) ?? { title: load.tripTitle, sold: 0, allocated: 0 };
    entry.sold += load.sold;
    entry.allocated += load.allocated;
    tripLoads.set(load.tripId, entry);
  }
  const seats = [...tripLoads]
    .map(([key, v]) => ({ key, ...v, rate: v.allocated ? v.sold / v.allocated : 0 }))
    .sort((a, b) => b.rate - a.rate || a.title.localeCompare(b.title))
    .slice(0, 10);
  const seatsShare = seatsFilled(
    loads.filter((l) => !filtering || tripIds.has(l.tripId) || filters.trip === l.tripId),
  );
  const noBookings = confirmed.length === 0 ? tTop("empty") : null;
  const countItems = <K extends string>(
    rows: { key: K; count: number }[],
    label: (k: K) => string,
  ) =>
    rows.map((row) => ({
      key: row.key,
      label: label(row.key),
      value: row.count,
      display: String(row.count),
    }));

  return (
    <div className="flex flex-col gap-4">
      {share !== null && agencies.length > 1 && (
        <p className="text-body text-ink">{t("concentration", { share: percent.format(share) })}</p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          id="lead-time"
          title={t("leadTime.title")}
          subtitle={t("leadTime.subtitle")}
          tableLabel={tCharts("showTable")}
          empty={noBookings}
        >
          <BarList
            label={t("leadTime.title")}
            items={countItems(lead, (k) => t(`leadTime.groups.${k}`))}
          />
        </ChartCard>
        <ChartCard
          id="party"
          title={t("party.title")}
          subtitle={t("party.subtitle")}
          tableLabel={tCharts("showTable")}
          empty={noBookings}
        >
          <BarList
            label={t("party.title")}
            items={countItems(party, (k) => t(`party.groups.${k}`))}
          />
        </ChartCard>
        <ChartCard
          id="markets"
          title={t("markets.title")}
          subtitle={t("markets.subtitle")}
          tableLabel={tCharts("showTable")}
          empty={noBookings}
        >
          <BarList
            label={t("markets.title")}
            items={markets.map((row) => ({
              key: row.key,
              label: row.key === "other" ? tTop("other") : row.label,
              value: row.count,
              display: count(row.count),
            }))}
          />
        </ChartCard>
        <ChartCard
          id="language"
          title={t("language.title")}
          tableLabel={tCharts("showTable")}
          empty={noBookings}
        >
          <BarList
            label={t("language.title")}
            items={countItems(languages, (k) => t(`language.${k}`))}
          />
        </ChartCard>
        <ChartCard
          id="payments"
          title={t("payments.title")}
          subtitle={t("payments.subtitle")}
          tableLabel={tCharts("showTable")}
          empty={payment.attempts === 0 ? t("payments.none") : null}
        >
          <p className="text-small text-ink">
            {t("payments.success", {
              rate: payment.successRate === null ? "—" : percent.format(payment.successRate),
              paid: payment.paid,
              failed: payment.failed,
              attempts: payment.attempts,
            })}
          </p>
          {payment.failureReasons.length > 0 && (
            <>
              <p className="text-small font-semibold text-ink">{t("payments.reasons")}</p>
              <BarList
                label={t("payments.reasons")}
                items={payment.failureReasons.map((row) => ({
                  key: row.reason,
                  label: t.has(`payments.reasonLabels.${row.reason}`)
                    ? t(`payments.reasonLabels.${row.reason}` as Parameters<typeof t>[0])
                    : row.reason,
                  value: row.count,
                  display: String(row.count),
                }))}
              />
            </>
          )}
        </ChartCard>
        <ChartCard
          id="cancellations"
          title={t("cancellations.title")}
          subtitle={t("cancellations.subtitle")}
          tableLabel={tCharts("showTable")}
          empty={cancelled.every((row) => row.count === 0) ? t("cancellations.none") : null}
        >
          <BarList
            label={t("cancellations.title")}
            items={countItems(cancelled, (k) => t(`cancellations.${k}`))}
          />
        </ChartCard>
        <ChartCard
          id="seats"
          title={t("seats.title")}
          subtitle={
            seatsShare === null
              ? t("seats.subtitle")
              : `${t("seats.subtitle")} · ${percent.format(seatsShare)}`
          }
          tableLabel={tCharts("showTable")}
          empty={seats.length === 0 ? t("seats.none") : null}
        >
          <BarList
            label={t("seats.title")}
            emptyValue={percent.format(0)}
            items={seats.map((row) => ({
              key: row.key,
              label: row.title,
              value: row.rate,
              display: percent.format(row.rate),
              note: t("seats.line", { sold: row.sold, allocated: row.allocated }),
              href: `/admin/trips/${row.key}`,
            }))}
          />
        </ChartCard>
        <ChartCard
          id="ratings"
          title={t("ratings.title")}
          subtitle={t("ratings.subtitle")}
          tableLabel={tCharts("showTable")}
          empty={ratings.average === null ? t("ratings.none") : null}
        >
          {ratings.average !== null && (
            <p className="text-small text-ink">
              {t("ratings.average", {
                average: stars.format(ratings.average),
                count: ratings.reviews,
              })}
            </p>
          )}
          <BarList
            label={t("ratings.title")}
            items={ratings.stars.map((row) => ({
              key: String(row.rating),
              label: t("ratings.stars", { rating: row.rating }),
              value: row.count,
              display: String(row.count),
            }))}
          />
          {ratings.months.length > 1 && (
            <>
              <p className="text-small font-semibold text-ink">{t("ratings.byMonth")}</p>
              <BarList
                label={t("ratings.byMonth")}
                items={ratings.months.map((row) => ({
                  key: row.month,
                  label: bucketLabel(row.month, "month"),
                  value: row.average,
                  display: stars.format(row.average),
                  note: t("ratings.monthLine", { count: row.reviews }),
                }))}
              />
            </>
          )}
        </ChartCard>
        <ChartCard
          id="repeat"
          title={t("repeat.title")}
          subtitle={t("repeat.subtitle")}
          tableLabel={tCharts("showTable")}
          empty={customers.customers === 0 ? t("repeat.none") : null}
        >
          <p className="text-small text-ink">
            {t("repeat.line", {
              repeat: customers.repeat,
              customers: customers.customers,
              share: percent.format(
                customers.customers === 0 ? 0 : customers.repeat / customers.customers,
              ),
            })}
          </p>
        </ChartCard>
        <ChartCard
          id="agencies"
          title={tTop("agencies")}
          subtitle={tTop("subtitle")}
          tableLabel={tCharts("showTable")}
          empty={noBookings}
        >
          <BarList
            label={tTop("agencies")}
            emptyValue={money(0)}
            items={agencies.map((row) => ({
              key: row.key,
              label: row.key === "other" ? tTop("other") : row.label,
              value: row.value,
              display: money(row.value),
              note: count(row.count),
              href: row.key === "other" ? undefined : `/admin/agencies/${row.key}`,
            }))}
          />
        </ChartCard>
      </div>
    </div>
  );
}
