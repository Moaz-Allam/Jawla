import { getTranslations, setRequestLocale } from "next-intl/server";
import { cache, Suspense } from "react";
import { KpiCard, KpiSkeleton, type ChangeLabels } from "@/components/admin/kpi-card";
import { PeriodBar } from "@/components/admin/period-bar";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { amountChange, computeKpis, rateChange } from "@/lib/admin/analytics/metrics";
import { type Period, parsePeriod } from "@/lib/admin/analytics/period";
import {
  attention,
  bookingFacts,
  openSettlements,
  owedTotals,
  settlementFacts,
} from "@/lib/admin/analytics/queries";
import { requireStaffPage } from "@/lib/auth/session";
import { cairoToday } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Admin dashboard plan, "Overview": the admin home. Key numbers for the period against the one
// before, what needs an admin now, and what Leal owes agencies. Each section loads on its own.

const loadOpenSettlements = cache(async () => openSettlements(await createClient()));

const money = (piasters: number) => formatEgp(piasters, "en");
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const sectionTitle = "mb-3 text-h2 font-bold text-ink md:text-h2-lg";

export default async function AdminOverviewPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const today = cairoToday();
  const period = parsePeriod(await searchParams, today);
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

      <section aria-labelledby="overview-kpis" className="flex flex-col gap-4">
        <h2 id="overview-kpis" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("kpis.title")}
        </h2>
        <PeriodBar period={period} path="/admin" today={today} />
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
  const supabase = await createClient();
  const [bookings, settlements] = await Promise.all([
    bookingFacts(supabase, period.previous.from, period.to),
    settlementFacts(supabase, period.previous.from, period.to),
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
