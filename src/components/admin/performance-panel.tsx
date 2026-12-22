import { getTranslations } from "next-intl/server";
import { KpiCard, type ChangeLabels } from "@/components/admin/kpi-card";
import { BarList } from "@/components/admin/charts/chart-card";
import { formatValue } from "@/components/admin/charts/format";
import { Link } from "@/i18n/navigation";
import { matches, rankBy } from "@/lib/admin/analytics/breakdowns";
import { amountChange, computeKpis, rateChange } from "@/lib/admin/analytics/metrics";
import { addDays } from "@/lib/admin/analytics/period";
import {
  bookingDetails,
  openSettlements,
  owedTotals,
  settlementFacts,
} from "@/lib/admin/analytics/queries";
import { cairoToday } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";

// Admin dashboard plan, "Agencies, Trips": how one agency or trip has done over the last 90 days,
// against the 90 before, with a link to the Analytics page filtered to it.

export const PERFORMANCE_DAYS = 90;
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });

export async function PerformancePanel({
  agencyId = null,
  tripId = null,
}: {
  agencyId?: string | null;
  tripId?: string | null;
}) {
  const t = await getTranslations({ locale: "en", namespace: "admin.performance" });
  const tKpis = await getTranslations({ locale: "en", namespace: "admin.overview.kpis" });
  const today = cairoToday();
  const range = { from: addDays(today, -(PERFORMANCE_DAYS - 1)), to: today };
  const previous = {
    from: addDays(range.from, -PERFORMANCE_DAYS),
    to: addDays(range.from, -1),
  };
  const supabase = await createClient();
  const [all, settlements, open] = await Promise.all([
    bookingDetails(supabase, previous.from, today),
    settlementFacts(supabase, previous.from, today),
    agencyId ? openSettlements(supabase) : Promise.resolve([]),
  ]);
  const bookings = all.filter((b) =>
    matches(b, { agency: agencyId, destination: null, trip: tripId }),
  );
  const ids = new Set(bookings.map((b) => b.id));
  const mine = settlements.filter((s) => ids.has(s.bookingId));
  const now = computeKpis(range, bookings, mine);
  const before = computeKpis(previous, bookings, mine);
  const owed = agencyId ? owedTotals(open.filter((row) => row.agencyId === agencyId)) : null;
  const labels: ChangeLabels = {
    up: (value) => t("up", { value }),
    down: (value) => t("down", { value }),
    flat: t("flat"),
    new: t("new"),
    none: t("none"),
  };
  const trips = agencyId
    ? rankBy(range, bookings, (b) => ({ key: b.tripId, label: b.tripTitle }), 5)
    : [];
  const query = Object.fromEntries(
    Object.entries({ agency: agencyId, trip: tripId }).filter(
      (entry): entry is [string, string] => entry[1] !== null,
    ),
  );

  return (
    <section
      aria-labelledby="performance"
      className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 id="performance" className="text-h2 font-bold text-ink md:text-h2-lg">
            {t("title")}
          </h2>
          <p className="text-small text-ink-muted">{t("subtitle", { days: PERFORMANCE_DAYS })}</p>
        </div>
        <Link
          href={{ pathname: "/admin/analytics", query }}
          className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("analytics")}
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={tKpis("bookedValue")}
          value={formatValue(now.bookedValue, "egp")}
          change={amountChange(now.bookedValue, before.bookedValue)}
          labels={labels}
        />
        <KpiCard
          label={tKpis("confirmedBookings")}
          value={String(now.confirmedBookings)}
          hint={tKpis("confirmedBookingsHint", { travellers: now.travellers })}
          change={amountChange(now.confirmedBookings, before.confirmedBookings)}
          labels={labels}
        />
        <KpiCard
          label={tKpis("cancellationRate")}
          value={now.cancellationRate === null ? "—" : percent.format(now.cancellationRate)}
          change={rateChange(now.cancellationRate, before.cancellationRate)}
          labels={labels}
          goodWhen="down"
        />
        {owed ? (
          <div className="flex flex-col gap-1 rounded-card bg-surface p-4 shadow-card">
            <p className="text-small font-semibold text-ink-muted">{t("owedNow")}</p>
            <p className="text-h2 font-bold text-ink">{formatValue(owed.owedNow.amount, "egp")}</p>
            <p className="text-small text-ink-muted">
              {t("owedLater", { amount: formatValue(owed.upcoming.amount, "egp") })}
            </p>
          </div>
        ) : (
          <KpiCard
            label={tKpis("commissionKept")}
            value={formatValue(now.commissionKept, "egp")}
            change={amountChange(now.commissionKept, before.commissionKept)}
            labels={labels}
          />
        )}
      </div>
      {agencyId && trips.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-body font-bold text-ink">{t("topTrips")}</h3>
          <BarList
            label={t("topTrips")}
            items={trips.map((row) => ({
              key: row.key,
              label: row.key === "other" ? t("otherTrips") : row.label,
              value: row.value,
              display: formatValue(row.value, "egp"),
              note: t("bookings", { count: row.count }),
              href: row.key === "other" ? undefined : `/admin/trips/${row.key}`,
            }))}
          />
        </div>
      )}
    </section>
  );
}
