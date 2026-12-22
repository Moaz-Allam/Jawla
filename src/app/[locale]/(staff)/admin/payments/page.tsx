import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { PAYMENT_TABS, parsePaymentsQuery } from "@/lib/admin/operations-params";
import { listPayments, paymentCounts } from "@/lib/admin/operations-queries";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "../booking-money";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Spec 0009 AC-4 (brief §24): every payment by status, newest first, then id, 50 per page, with a
// count on each tab. CREATED payments appear under Pending.
export default async function AdminPaymentsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const { tab, page } = parsePaymentsQuery(await searchParams);
  const supabase = await createClient();
  const [{ rows, total }, counts] = await Promise.all([
    listPayments(supabase, tab, page),
    paymentCounts(supabase),
  ]);
  const t = await getTranslations({ locale: "en", namespace: "admin.ops.payments" });
  const tStatus = await getTranslations({ locale: "en", namespace: "admin.departure.bookings" });
  const cell = "px-4 py-3 align-top";

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </header>

      <nav aria-label={t("title")} className="-mx-1 overflow-x-auto">
        <ul className="flex gap-1 px-1">
          {PAYMENT_TABS.map((option) => (
            <li key={option}>
              <Link
                href={{
                  pathname: "/admin/payments",
                  query: option === "all" ? {} : { tab: option },
                }}
                aria-current={option === tab ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  option === tab ? "bg-primary text-surface" : "bg-surface text-primary shadow-card"
                }`}
              >
                {t("tabCount", { label: t(`tabs.${option}`), count: counts[option] })}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 text-body text-ink-muted">
          {t("empty")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-card bg-surface shadow-card">
          <table className="w-full min-w-[56rem] text-start text-small">
            <thead className="border-b border-ink-muted/20 text-ink-muted">
              <tr>
                {(
                  [
                    "reference",
                    "requested",
                    "paid",
                    "provider",
                    "status",
                    "created",
                    "ended",
                    "reason",
                  ] as const
                ).map((column) => (
                  <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                    {t(`columns.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-ink-muted/10 last:border-b-0">
                  <td className={`${cell} whitespace-nowrap`}>
                    <Link
                      href={`/admin/bookings/${row.reference}`}
                      className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {row.reference}
                    </Link>
                  </td>
                  <td className={`${cell} whitespace-nowrap`}>{money(row.requested)}</td>
                  <td className={`${cell} whitespace-nowrap font-semibold`}>
                    {row.paid ? money(row.paid) : "—"}
                  </td>
                  <td className={cell}>{row.provider}</td>
                  <td className={`${cell} whitespace-nowrap`}>
                    {tStatus(`paymentStatuses.${row.status}` as Parameters<typeof tStatus>[0])}
                  </td>
                  <td className={`${cell} whitespace-nowrap text-ink-muted`}>
                    {formatCairo(row.createdAt)}
                  </td>
                  <td className={`${cell} whitespace-nowrap text-ink-muted`}>
                    {row.endedAt ? formatCairo(row.endedAt) : "—"}
                  </td>
                  <td className={cell}>
                    {row.failureReason
                      ? tStatus(
                          `failureReasons.${row.failureReason}` as Parameters<typeof tStatus>[0],
                        )
                      : "—"}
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
        path="/admin/payments"
        query={tab === "all" ? {} : { tab }}
      />
    </div>
  );
}
