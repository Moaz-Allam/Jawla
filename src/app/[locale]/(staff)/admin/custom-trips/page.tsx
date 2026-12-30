import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { parsePage } from "@/lib/admin/paging";
import { requireStaffPage } from "@/lib/auth/session";
import { adminCustomRequests } from "@/lib/custom-trips/admin-queries";
import { REQUEST_STATUSES } from "@/lib/custom-trips/schemas";
import { formatTripDate } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { REQUEST_TONES } from "./tones";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin.ops.customTrips" });
  return { title: t("metaTitle") };
}

const tab =
  "inline-flex min-h-11 items-center rounded-pill px-4 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

// Spec 0033 AC-24: every custom trip request, newest first, with how many offers it has. No email goes to an
// admin about them; this is where to look.
export default async function AdminCustomTripsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const query = await searchParams;
  const status = REQUEST_STATUSES.find((item) => item === query.status) ?? null;
  const page = parsePage(query.page);
  const [{ rows, total }, t] = await Promise.all([
    adminCustomRequests(await createClient(), { status, page }),
    getTranslations({ locale: "en", namespace: "admin.ops.customTrips" }),
  ]);
  const head = "py-2 pe-4 text-start font-semibold";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-1 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </div>
      <nav aria-label={t("filterLabel")}>
        <ul className="flex flex-wrap gap-2">
          {[null, ...REQUEST_STATUSES].map((item) => (
            <li key={item ?? "all"}>
              <Link
                href={item ? `/admin/custom-trips?status=${item}` : "/admin/custom-trips"}
                aria-current={status === item ? "page" : undefined}
                className={`${tab} ${status === item ? "bg-primary text-surface" : "bg-surface text-ink hover:text-primary"}`}
              >
                {t(item ? `status.${item}` : "all")}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <section
        aria-labelledby="custom-trips-list"
        className="rounded-card bg-surface p-5 shadow-card md:p-6"
      >
        <h2 id="custom-trips-list" className="sr-only">
          {t(status ? `status.${status}` : "all")}
        </h2>
        {rows.length === 0 ? (
          <p className="text-body text-ink-muted">{t("empty")}</p>
        ) : (
          <div className="ph-no-capture overflow-x-auto" data-ph-mask>
            <table className="w-full min-w-[760px] text-start text-small">
              <thead>
                <tr className="border-b border-ink-muted/20 text-ink-muted">
                  <th className={head}>{t("columns.sent")}</th>
                  <th className={head}>{t("columns.places")}</th>
                  <th className={head}>{t("columns.trip")}</th>
                  <th className={head}>{t("columns.customer")}</th>
                  <th className={head}>{t("columns.offers")}</th>
                  <th className={head}>{t("columns.status")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-muted/15">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pe-4 whitespace-nowrap">
                      <Link
                        href={`/admin/custom-trips/${row.id}`}
                        className="font-semibold text-primary underline underline-offset-4"
                      >
                        {formatCairo(row.createdAt)}
                      </Link>
                    </td>
                    <td className="py-3 pe-4 text-ink">
                      {row.places.length > 0 ? row.places.join(", ") : t("anyPlace")}
                    </td>
                    <td className="py-3 pe-4 text-ink">
                      {formatTripDate(row.tripDate, "en")}
                      <span className="block text-ink-muted">
                        {t("nightsPeople", { nights: row.nights, people: row.people })}
                      </span>
                    </td>
                    <td className="py-3 pe-4 break-all text-ink">
                      {row.customerEmail ?? t("accountDeleted")}
                    </td>
                    <td className="py-3 pe-4 text-ink">
                      {t("offersOf", { sent: row.sent, agencies: row.agencies })}
                      {row.drafts > 0 && (
                        <span className="block text-ink-muted">
                          {t("drafts", { count: row.drafts })}
                        </span>
                      )}
                    </td>
                    <td className="py-3">
                      <StatusBadge tone={REQUEST_TONES[row.status]}>
                        {t(`status.${row.status}`)}
                      </StatusBadge>
                      {row.bookingReference && (
                        <Link
                          href={`/admin/bookings/${row.bookingReference}`}
                          className="mt-1 block font-semibold text-primary underline underline-offset-4"
                        >
                          {row.bookingReference}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={page}
          total={total}
          path="/admin/custom-trips"
          query={status ? { status } : {}}
        />
      </section>
    </div>
  );
}
