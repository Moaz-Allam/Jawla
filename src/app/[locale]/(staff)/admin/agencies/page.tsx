import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { formatValue } from "@/components/admin/charts/format";
import { PERFORMANCE_DAYS } from "@/components/admin/performance-panel";
import { recentActivity } from "@/lib/admin/analytics/queries";
import { parsePage } from "@/lib/admin/paging";
import { cairoToday } from "@/lib/departures/time";
import { listAgencies } from "@/lib/admin/queries";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { verificationStatusTone } from "@/lib/verification/logic";
import { CreateAgencyForm } from "./create-agency-form";

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export default async function AgenciesPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const page = parsePage((await searchParams).page);
  const supabase = await createClient();
  const [{ rows, total }, activity] = await Promise.all([
    listAgencies(supabase, page),
    recentActivity(supabase, cairoToday(), PERFORMANCE_DAYS),
  ]);
  const t = await getTranslations({ locale: "en", namespace: "admin" });

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("agencies.title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("agencies.intro")}</p>
      </header>

      <section
        aria-labelledby="create-agency"
        className="rounded-card bg-surface p-5 shadow-card md:p-6"
      >
        <h2 id="create-agency" className="mb-4 text-h2 font-bold text-ink md:text-h2-lg">
          {t("agencies.createTitle")}
        </h2>
        <CreateAgencyForm />
      </section>

      <section aria-labelledby="agency-list">
        <h2 id="agency-list" className="sr-only">
          {t("agencies.title")}
        </h2>
        {rows.length === 0 ? (
          <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 text-body text-ink-muted">
            {t("agencies.empty")}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-card bg-surface shadow-card">
            <table className="w-full min-w-[60rem] text-start text-body">
              <thead className="border-b border-ink-muted/20 text-small text-ink-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("agencies.columns.name")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("agencies.columns.status")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("agencies.columns.verification")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("agencies.columns.bookings90")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("agencies.columns.value90")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("agencies.columns.login")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    {t("agencies.columns.created")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((agency) => (
                  <tr key={agency.id} className="border-b border-ink-muted/10 last:border-b-0">
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/agencies/${agency.id}`}
                        className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {agency.name}
                      </Link>
                      <p className="text-small text-ink-muted" dir="ltr">
                        {agency.slug}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {agency.disabledAt ? (
                        <StatusBadge tone="danger">{t("status.disabled")}</StatusBadge>
                      ) : (
                        <StatusBadge tone="success">{t("status.active")}</StatusBadge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {/* Spec 0006 AC-21: a text pill, never colour alone. */}
                      <StatusBadge tone={verificationStatusTone(agency.verificationStatus)}>
                        {t(`verification.statuses.${agency.verificationStatus}`)}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3 text-small tabular-nums">
                      {activity.agencies.get(agency.id)?.bookings ?? 0}
                    </td>
                    <td className="px-4 py-3 text-small whitespace-nowrap tabular-nums">
                      {formatValue(activity.agencies.get(agency.id)?.value ?? 0, "egp")}
                    </td>
                    <td className="px-4 py-3 text-small">
                      {agency.login ? (
                        agency.login.displayName
                      ) : (
                        <span className="text-ink-muted">{t("agencies.noLogin")}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-small text-ink-muted">
                      {formatCairo(agency.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={total} path="/admin/agencies" />
      </section>
    </div>
  );
}
