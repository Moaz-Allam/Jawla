import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { buttonClasses } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { PERFORMANCE_DAYS } from "@/components/admin/performance-panel";
import { recentActivity } from "@/lib/admin/analytics/queries";
import { parsePage } from "@/lib/admin/paging";
import { cairoToday } from "@/lib/departures/time";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { agencyOptions, listTrips, type TripStatus } from "@/lib/trips/queries";
import { TripStatusBadge } from "./trip-status-badge";

type Props = {
  searchParams: Promise<{
    page?: string | string[];
    agency?: string | string[];
    status?: string | string[];
  }>;
};

const STATUSES: TripStatus[] = ["draft", "published", "unpublished"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

// AC-8: 50 per page, newest change first, filterable by agency and status.
export default async function TripsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const params = await searchParams;
  const page = parsePage(params.page);
  const agencyId = UUID.test(first(params.agency)) ? first(params.agency) : null;
  const status = STATUSES.find((s) => s === first(params.status)) ?? null;

  const supabase = await createClient();
  const [{ rows, total }, agencies, activity] = await Promise.all([
    listTrips(supabase, page, { agencyId, status }),
    agencyOptions(supabase),
    recentActivity(supabase, cairoToday(), PERFORMANCE_DAYS),
  ]);
  const t = await getTranslations({ locale: "en", namespace: "admin.trips" });
  const filtered = agencyId !== null || status !== null;
  const query: Record<string, string> = {
    ...(agencyId ? { agency: agencyId } : {}),
    ...(status ? { status } : {}),
  };

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
          <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
        </div>
        <Link href="/admin/trips/new" className={buttonClasses("primary")}>
          {t("new")}
        </Link>
      </header>

      <form
        // Keyed by the query: Clear is a client side navigation, and the uncontrolled boxes would
        // keep their old values.
        key={JSON.stringify(query)}
        method="get"
        aria-label={t("filters.label")}
        className="flex flex-wrap items-end gap-4 rounded-card bg-surface p-4 shadow-card"
      >
        <label className="flex flex-col gap-1.5 text-small font-semibold text-ink">
          {t("filters.agency")}
          <select
            name="agency"
            defaultValue={agencyId ?? ""}
            className="min-h-11 rounded-control border border-ink-muted bg-surface px-3 text-body font-normal focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
          >
            <option value="">{t("filters.allAgencies")}</option>
            {agencies.map((agency) => (
              <option key={agency.id} value={agency.id}>
                {agency.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-small font-semibold text-ink">
          {t("filters.status")}
          <select
            name="status"
            defaultValue={status ?? ""}
            className="min-h-11 rounded-control border border-ink-muted bg-surface px-3 text-body font-normal focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
          >
            <option value="">{t("filters.allStatuses")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={buttonClasses("secondary")}>
          {t("filters.apply")}
        </button>
        {filtered && (
          <Link
            href="/admin/trips"
            className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("filters.clear")}
          </Link>
        )}
      </form>

      <section aria-labelledby="trip-list">
        <h2 id="trip-list" className="sr-only">
          {t("title")}
        </h2>
        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-4 rounded-card border border-dashed border-ink-muted/40 bg-surface p-6">
            <p className="text-body text-ink-muted">{filtered ? t("emptyFiltered") : t("empty")}</p>
            {!filtered && (
              <Link href="/admin/trips/new" className={buttonClasses("primary")}>
                {t("new")}
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-card bg-surface shadow-card">
            <table className="w-full min-w-[48rem] text-start text-body">
              <thead className="border-b border-ink-muted/20 text-small text-ink-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("columns.title")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("columns.agency")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("columns.destination")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("columns.status")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("columns.bookings90")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("columns.updated")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((trip) => (
                  <tr key={trip.id} className="border-b border-ink-muted/10 last:border-b-0">
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/trips/${trip.id}`}
                        className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {trip.title}
                      </Link>
                      <p className="text-small text-ink-muted" dir="ltr">
                        /trips/{trip.slug}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-small">{trip.agency.name}</td>
                    <td className="px-4 py-3 text-small">{trip.destination.name}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <TripStatusBadge status={trip.status} label={t(`status.${trip.status}`)} />
                        {trip.hiddenByAdmin && (
                          <StatusBadge tone="danger">{t("status.hidden")}</StatusBadge>
                        )}
                        {trip.status === "published" && trip.agency.disabledAt && (
                          <StatusBadge tone="danger">{t("hiddenAgencyDisabled")}</StatusBadge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-small tabular-nums">
                      {activity.trips.get(trip.id)?.bookings ?? 0}
                    </td>
                    <td className="px-4 py-3 text-small text-ink-muted">
                      {formatCairo(trip.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={total} path="/admin/trips" query={query} />
      </section>
    </div>
  );
}
