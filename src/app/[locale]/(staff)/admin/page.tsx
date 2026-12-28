import { getTranslations, setRequestLocale } from "next-intl/server";
import { cache, Suspense } from "react";
import { KpiCard, KpiSkeleton, type ChangeLabels } from "@/components/admin/kpi-card";
import { PeriodBar } from "@/components/admin/period-bar";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { BarList, ChartCard } from "@/components/admin/charts/chart-card";
import { formatValue } from "@/components/admin/charts/format";
import { TimeChart } from "@/components/admin/charts/time-chart";
import {
  outcomeSeries,
  rankBy,
  seatsFilled,
  type SeriesPoint,
  valueSeries,
} from "@/lib/admin/analytics/breakdowns";
import { amountChange, computeKpis, rateChange } from "@/lib/admin/analytics/metrics";
import {
  addDays,
  bucketLabel,
  type Grain,
  type Period,
  parsePeriod,
  periodQuery,
} from "@/lib/admin/analytics/period";
import {
  attention,
  bookingDetails,
  customerCounts,
  departureLoads,
  openSettlements,
  owedTotals,
  settlementFacts,
} from "@/lib/admin/analytics/queries";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { requireStaffPage } from "@/lib/auth/session";
import { cairoToday } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";

/** Leal's PostHog project (US cloud, 631004): visitors, pages, and traffic sources live there. */
const POSTHOG_WEB_ANALYTICS = "https://us.posthog.com/project/631004/web";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Admin dashboard plan, "Overview": the admin home. Key numbers for the period against the one
// before, what needs an admin now, how many customers there are, and what Leal owes agencies. Each
// section loads on its own.

const loadOpenSettlements = cache(async () => openSettlements(await createClient()));
const loadBookings = cache(async (from: string, to: string) =>
  bookingDetails(await createClient(), from, to),
);
const loadSettlements = cache(async (from: string, to: string) =>
  settlementFacts(await createClient(), from, to),
);

const DEPARTURE_DAYS = 14;
const DEPARTURE_ROWS = 10;

const money = (piasters: number) => formatEgp(piasters, "en");
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const count = new Intl.NumberFormat("en");
const sectionTitle = "mb-3 text-h2 font-bold text-ink md:text-h2-lg";

export default async function AdminOverviewPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const today = cairoToday();
  const raw = await searchParams;
  const period = parsePeriod(raw, today);
  const basis = raw.basis === "travel" ? "travel" : "booked";
  const t = await getTranslations({ locale: "en", namespace: "admin.overview" });

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </header>

      <section aria-labelledby="overview-attention">
        <h2 id="overview-attention" className={sectionTitle}>
          {t("attention.title")}
        </h2>
        <Suspense fallback={<KpiSkeleton label={t("loading")} />}>
          <AttentionList />
        </Suspense>
      </section>

      <section aria-labelledby="overview-customers">
        <div className="mb-3">
          <h2 id="overview-customers" className="text-h2 font-bold text-ink md:text-h2-lg">
            {t("customers.title")}
          </h2>
          <p className="text-small text-ink-muted">{t("customers.subtitle")}</p>
        </div>
        <Suspense fallback={<KpiSkeleton label={t("loading")} />}>
          <Customers />
        </Suspense>
      </section>

      <section aria-labelledby="overview-kpis" className="flex flex-col gap-4">
        <h2 id="overview-kpis" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("kpis.title")}
        </h2>
        <PeriodBar
          period={period}
          path="/admin"
          today={today}
          query={basis === "travel" ? { basis } : {}}
        />
        <Suspense
          fallback={
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <KpiSkeleton key={i} label={t("loading")} />
              ))}
            </div>
          }
        >
          <KeyNumbers period={period} />
        </Suspense>
      </section>

      <section aria-labelledby="overview-trends" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="overview-trends" className="text-h2 font-bold text-ink md:text-h2-lg">
            {t("charts.title")}
          </h2>
          <Link
            href="/admin/analytics"
            className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("analyticsLink")}
          </Link>
          <a
            href={POSTHOG_WEB_ANALYTICS}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("posthogLink")}
            <span className="sr-only"> {t("newTab")}</span>
          </a>
        </div>
        <Suspense fallback={<KpiSkeleton label={t("loading")} />}>
          <Trends period={period} basis={basis} />
        </Suspense>
      </section>

      <section aria-labelledby="overview-departures">
        <h2 id="overview-departures" className={sectionTitle}>
          {t("departures.title")}
        </h2>
        <Suspense fallback={<KpiSkeleton label={t("loading")} />}>
          <NextDepartures today={today} />
        </Suspense>
      </section>

      <section aria-labelledby="overview-top" className="flex flex-col gap-4">
        <h2 id="overview-top" className="sr-only">
          {t("top.trips")}
        </h2>
        <Suspense fallback={<KpiSkeleton label={t("loading")} />}>
          <TopLists period={period} />
        </Suspense>
      </section>

      <section aria-labelledby="overview-owed">
        <h2 id="overview-owed" className={sectionTitle}>
          {t("owed.title")}
        </h2>
        <Suspense fallback={<KpiSkeleton label={t("loading")} />}>
          <OwedToAgencies />
        </Suspense>
      </section>
    </div>
  );
}

async function KeyNumbers({ period }: { period: Period }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.kpis" });
  const [bookings, settlements] = await Promise.all([
    loadBookings(period.previous.from, period.to),
    loadSettlements(period.previous.from, period.to),
  ]);
  const now = computeKpis(period, bookings, settlements);
  const before = computeKpis(period.previous, bookings, settlements);
  const labels: ChangeLabels = {
    up: (value) => t("change.up", { value }),
    down: (value) => t("change.down", { value }),
    flat: t("change.flat"),
    new: t("change.new"),
    none: t("change.none"),
  };
  const rate = (value: number | null) => (value === null ? t("noData") : percent.format(value));

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <KpiCard
        label={t("bookedValue")}
        value={money(now.bookedValue)}
        hint={t("bookedValueHint")}
        change={amountChange(now.bookedValue, before.bookedValue)}
        labels={labels}
      />
      <KpiCard
        label={t("commissionKept")}
        value={money(now.commissionKept)}
        hint={t("commissionKeptHint")}
        change={amountChange(now.commissionKept, before.commissionKept)}
        labels={labels}
      />
      <KpiCard
        label={t("confirmedBookings")}
        value={String(now.confirmedBookings)}
        hint={t("confirmedBookingsHint", { travellers: now.travellers })}
        change={amountChange(now.confirmedBookings, before.confirmedBookings)}
        labels={labels}
      />
      <KpiCard
        label={t("averageBookingValue")}
        value={now.averageBookingValue === null ? t("noData") : money(now.averageBookingValue)}
        hint={t("averageBookingValueHint")}
        change={amountChange(now.averageBookingValue, before.averageBookingValue)}
        labels={labels}
      />
      <KpiCard
        label={t("checkoutConversion")}
        value={rate(now.checkoutConversion)}
        hint={t("checkoutConversionHint", {
          confirmed: Math.round((now.checkoutConversion ?? 0) * now.checkouts),
          checkouts: now.checkouts,
        })}
        change={rateChange(now.checkoutConversion, before.checkoutConversion)}
        labels={labels}
      />
      <KpiCard
        label={t("cancellationRate")}
        value={rate(now.cancellationRate)}
        hint={t("cancellationRateHint")}
        change={rateChange(now.cancellationRate, before.cancellationRate)}
        labels={labels}
        goodWhen="down"
      />
    </div>
  );
}

/** Owner 2026-12-23: how many customers Leal has, over all time (the period bar never changes it). */
async function Customers() {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.customers" });
  const counts = await customerCounts(await createClient());
  const cards = [
    { key: "signedUp", value: counts.signedUp, hint: t("signedUpHint") },
    {
      key: "paid",
      value: counts.paid,
      hint:
        counts.paidWithoutAccount === 0
          ? t("paidHint")
          : `${t("paidHint")} ${t("guests", { count: counts.paidWithoutAccount })}`,
    },
  ] as const;
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {cards.map(({ key, value, hint }) => (
        <div key={key} className="flex flex-col gap-1 rounded-card bg-surface p-4 shadow-card">
          <dt className="text-small font-semibold text-ink-muted">{t(key)}</dt>
          <dd className="text-h2 font-bold text-ink tabular-nums">{count.format(value)}</dd>
          <dd className="text-small text-ink-muted">{hint}</dd>
        </div>
      ))}
    </dl>
  );
}

async function AttentionList() {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.attention" });
  const supabase = await createClient();
  const items = await attention(supabase, await loadOpenSettlements());
  const rows: { key: string; text: string; href: string; detail?: string }[] = [];
  if (items.openRequests.count > 0) {
    rows.push({
      key: "requests",
      text: t("openRequests", { count: items.openRequests.count }),
      detail: items.openRequests.oldestAt
        ? t("oldest", { time: formatCairo(items.openRequests.oldestAt) })
        : undefined,
      href: "/admin/bookings#open-requests",
    });
  }
  if (items.cancelledDepartures > 0) {
    rows.push({
      key: "cancelled",
      text: t("cancelledDepartures", { count: items.cancelledDepartures }),
      href: "/admin/bookings#cancelled-departures",
    });
  }
  if (items.stuckPayments > 0) {
    rows.push({
      key: "stuck",
      text: t("stuckPayments", { count: items.stuckPayments }),
      href: "/admin/payments?tab=pending",
    });
  }
  if (items.slowRefunds > 0) {
    rows.push({
      key: "refunds",
      text: t("slowRefunds", { count: items.slowRefunds }),
      href: "/admin/payments?tab=refund_pending",
    });
  }
  if (items.eligibleSettlements.count > 0) {
    rows.push({
      key: "settlements",
      text: t("eligibleSettlements", {
        count: items.eligibleSettlements.count,
        amount: money(items.eligibleSettlements.amount),
      }),
      href: "/admin/settlements",
    });
  }
  if (items.refundedAfterPayout > 0) {
    rows.push({
      key: "afterPayout",
      text: t("refundedAfterPayout", { count: items.refundedAfterPayout }),
      href: "/admin/settlements?status=all",
    });
  }
  if (items.tripsWaiting > 0) {
    rows.push({
      key: "trips",
      text: t("tripsWaiting", { count: items.tripsWaiting }),
      href: "/admin/photos",
    });
  }
  if (items.verificationsWaiting > 0) {
    rows.push({
      key: "verifications",
      text: t("verificationsWaiting", { count: items.verificationsWaiting }),
      href: "/admin/agencies",
    });
  }

  if (rows.length === 0) {
    return (
      <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-5 text-body text-ink-muted">
        {t("allClear")}
      </p>
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-ink-muted/15 rounded-card border-s-4 border-accent bg-surface shadow-card">
      {rows.map((row) => (
        <li key={row.key} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <p className="text-body text-ink">
            <span className="font-semibold">{row.text}</span>
            {row.detail && <span className="text-ink-muted">, {row.detail}</span>}
          </p>
          <Link
            href={row.href}
            className="inline-flex min-h-11 items-center rounded-control px-2 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("open")}
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function OwedToAgencies() {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.owed" });
  const totals = owedTotals(await loadOpenSettlements());
  const cards = [
    { key: "now", total: totals.owedNow, href: "/admin/settlements" },
    { key: "upcoming", total: totals.upcoming, href: "/admin/settlements?status=NOT_ELIGIBLE" },
    { key: "held", total: totals.held, href: "/admin/settlements?status=HELD" },
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map(({ key, total, href }) => (
          <Link
            key={key}
            href={href}
            className="flex flex-col gap-1 rounded-card bg-surface p-4 shadow-card hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span className="text-small font-semibold text-ink-muted">{t(key)}</span>
            <span className="text-h2 font-bold text-ink tabular-nums">{money(total.amount)}</span>
            <span className="text-small text-ink-muted">
              {t("bookings", { count: total.count })} · {t(`${key}Hint`)}
            </span>
          </Link>
        ))}
      </div>
      {totals.byAgency.length > 0 && (
        <div className="overflow-x-auto rounded-card bg-surface shadow-card">
          <table className="w-full min-w-[28rem] text-start text-small">
            <caption className="px-4 pt-3 text-start text-body font-semibold text-ink">
              {t("byAgency")}
            </caption>
            <thead className="border-b border-ink-muted/20 text-ink-muted">
              <tr>
                {(["agency", "amount", "count"] as const).map((column) => (
                  <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                    {t(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {totals.byAgency.map((row) => (
                <tr key={row.agencyId} className="border-b border-ink-muted/10 last:border-b-0">
                  <td className="px-4 py-3" dir="auto">
                    <Link
                      href={{ pathname: "/admin/settlements", query: { agency: row.agencyId } }}
                      className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {row.agencyName}
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap tabular-nums">
                    {money(row.amount)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{row.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function chartPoints(points: SeriesPoint[], grain: Grain) {
  return points.map((point) => ({
    bucket: point.bucket,
    label: bucketLabel(point.bucket, grain),
    values: point.values,
  }));
}

function tableRows(
  points: SeriesPoint[],
  grain: Grain,
  keys: string[],
  format: "egp" | "count",
  weekOf: (date: string) => string,
) {
  return points.map((point) => [
    grain === "week" ? weekOf(bucketLabel(point.bucket, grain)) : bucketLabel(point.bucket, grain),
    ...keys.map((key) => formatValue(point.values[key] ?? 0, format)),
  ]);
}

async function Trends({ period, basis }: { period: Period; basis: "booked" | "travel" }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.charts" });
  const [bookings, settlements] = await Promise.all([
    loadBookings(period.previous.from, period.to),
    loadSettlements(period.previous.from, period.to),
  ]);
  const values = valueSeries(period, period.grain, bookings, settlements, basis);
  const outcomes = outcomeSeries(period, period.grain, bookings);
  const hasValue = values.some((p) => Object.values(p.values).some((v) => v > 0));
  const hasOutcomes = outcomes.some((p) => p.values.kept! + p.values.cancelled! > 0);
  const valueSeriesKeys =
    basis === "booked"
      ? [
          { key: "value", label: t("value.value"), color: "var(--color-chart-1)" },
          { key: "commission", label: t("value.commission"), color: "var(--color-chart-2)" },
        ]
      : [{ key: "value", label: t("value.travelValue"), color: "var(--color-chart-1)" }];
  const outcomeKeys = [
    { key: "kept", label: t("outcomes.kept"), color: "var(--color-chart-1)" },
    { key: "cancelled", label: t("outcomes.cancelled"), color: "var(--color-chart-2)" },
  ];
  const weekOf = (date: string) => t("weekOf", { date });
  const query = periodQuery(period);

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t("basis.label")} className="flex flex-wrap items-center gap-1">
        <span className="me-2 text-small font-semibold text-ink-muted">{t("basis.label")}</span>
        {(["booked", "travel"] as const).map((option) => (
          <Link
            key={option}
            href={{
              pathname: "/admin",
              query: { ...query, ...(option === "travel" ? { basis: "travel" } : {}) },
            }}
            aria-current={basis === option ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              basis === option ? "bg-primary text-surface" : "bg-surface text-primary shadow-card"
            }`}
          >
            {t(`basis.${option}`)}
          </Link>
        ))}
      </nav>
      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard
          id="chart-value"
          title={t("value.title")}
          subtitle={basis === "booked" ? t("value.subtitle") : t("value.subtitleTravel")}
          legend={valueSeriesKeys}
          tableLabel={t("showTable")}
          empty={hasValue ? null : t("empty")}
          table={{
            headers: [t("bucket"), ...valueSeriesKeys.map((s) => s.label)],
            rows: tableRows(
              values,
              period.grain,
              valueSeriesKeys.map((s) => s.key),
              "egp",
              weekOf,
            ),
          }}
        >
          <TimeChart
            label={t("value.title")}
            data={chartPoints(values, period.grain)}
            series={valueSeriesKeys}
            format="egp"
          />
        </ChartCard>
        <ChartCard
          id="chart-outcomes"
          title={t("outcomes.title")}
          subtitle={t("outcomes.subtitle")}
          legend={outcomeKeys}
          tableLabel={t("showTable")}
          empty={hasOutcomes ? null : t("empty")}
          table={{
            headers: [t("bucket"), ...outcomeKeys.map((s) => s.label)],
            rows: tableRows(outcomes, period.grain, ["kept", "cancelled"], "count", weekOf),
          }}
        >
          <TimeChart
            label={t("outcomes.title")}
            data={chartPoints(outcomes, period.grain)}
            series={outcomeKeys}
            format="count"
            kind="stacked"
          />
        </ChartCard>
      </div>
    </div>
  );
}

async function NextDepartures({ today }: { today: string }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.departures" });
  const loads = await departureLoads(
    await createClient(),
    today,
    addDays(today, DEPARTURE_DAYS - 1),
  );
  if (loads.length === 0) {
    return (
      <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-5 text-body text-ink-muted">
        {t("empty")}
      </p>
    );
  }
  const filled = seatsFilled(loads);
  const shown = loads.slice(0, DEPARTURE_ROWS);
  return (
    <div className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow-card md:p-5">
      <p className="text-small text-ink-muted">{t("subtitle")}</p>
      <ul className="flex flex-col gap-3">
        {shown.map((load) => {
          const share = load.allocated ? Math.min(1, load.sold / load.allocated) : null;
          return (
            <li key={load.departureId} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-small">
                <span className="min-w-0 text-ink">
                  <Link
                    href={`/admin/trips/${load.tripId}/departures/${load.departureId}`}
                    className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    dir="auto"
                  >
                    {load.tripTitle}
                  </Link>
                  <span className="text-ink-muted">
                    {" "}
                    · {formatDepartureDateTime(load.departsAt)} ·{" "}
                    <span dir="auto">{load.agencyName}</span>
                  </span>
                </span>
                <span className="font-semibold text-ink tabular-nums">
                  {load.allocated === null
                    ? t("soldUnlimited", { sold: load.sold })
                    : t("sold", { sold: load.sold, allocated: load.allocated })}
                </span>
              </div>
              {share !== null && (
                <div className="h-2 w-full rounded-full bg-chart-grid" aria-hidden="true">
                  <div
                    className="h-2 rounded-full bg-chart-1"
                    style={{ width: `${Math.max(load.sold > 0 ? 2 : 0, share * 100)}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {loads.length > shown.length && (
        <p className="text-small text-ink-muted">
          {t("more", { count: loads.length - shown.length })}
        </p>
      )}
      {filled !== null && (
        <p className="text-small font-semibold text-ink">
          {t("filled", { rate: percent.format(filled) })}
        </p>
      )}
    </div>
  );
}

async function TopLists({ period }: { period: Period }) {
  const t = await getTranslations({ locale: "en", namespace: "admin.overview.top" });
  const tCharts = await getTranslations({ locale: "en", namespace: "admin.overview.charts" });
  const bookings = await loadBookings(period.previous.from, period.to);
  const lists = [
    {
      key: "trips",
      ranked: rankBy(period, bookings, (b) => ({ key: b.tripId, label: b.tripTitle }), 6),
      href: (key: string) => `/admin/trips/${key}`,
    },
    {
      key: "agencies",
      ranked: rankBy(period, bookings, (b) => ({ key: b.agencyId, label: b.agencyName }), 6),
      href: (key: string) => `/admin/agencies/${key}`,
    },
    {
      key: "destinations",
      ranked: rankBy(
        period,
        bookings,
        (b) => ({ key: b.destinationId ?? "none", label: b.destinationName }),
        6,
      ),
      href: null,
    },
  ] as const;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {lists.map((list) => (
        <ChartCard
          key={list.key}
          id={`top-${list.key}`}
          title={t(list.key)}
          subtitle={t("subtitle")}
          tableLabel={tCharts("showTable")}
          empty={list.ranked.length === 0 ? t("empty") : null}
        >
          <BarList
            label={t(list.key)}
            emptyValue={money(0)}
            items={list.ranked.map((row) => ({
              key: row.key,
              label: row.key === "other" ? t("other") : row.label,
              value: row.value,
              display: money(row.value),
              note: t("bookings", { count: row.count }),
              href: row.key !== "other" && list.href ? list.href(row.key) : undefined,
            }))}
          />
        </ChartCard>
      ))}
    </div>
  );
}
