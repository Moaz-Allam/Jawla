import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { PayoutBlock, PayoutCell } from "@/components/payouts/admin-payout";
import { buttonClasses } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { CAIRO_TIME_ZONE, formatCairo } from "@/lib/admin/audit-format";
import { openSettlements, owedTotals } from "@/lib/admin/analytics/queries";
import { openRequestReferences } from "@/lib/admin/cancellation-requests";
import { parseSettlementQuery, SETTLEMENT_STATUSES } from "@/lib/admin/operations-params";
import { filterOptions, listSettlements } from "@/lib/admin/operations-queries";
import { requireStaffPage } from "@/lib/auth/session";
import { payoutDetailsByAgency } from "@/lib/payouts/queries";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";
import type { StatusTone } from "@/components/ui/status-badge";
import { SettlementActionForm } from "../settlement-action-form";

// Admin dashboard plan: each state its own tone, so the rows to pay (Eligible) stand out.
const SETTLEMENT_TONES: Record<string, StatusTone> = {
  NOT_ELIGIBLE: "neutral",
  ELIGIBLE: "warning",
  PROCESSING: "info",
  SETTLED: "success",
  HELD: "danger",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const FORM_ID = "settlement-batch";

// Spec 0009 AC-9 (brief §18, §24): settlements by eligible date, filtered by status (default Eligible),
// agency, and departure dates; with an agency picked, the filtered list's total (computed in SQL).
// Row checkboxes point at the batch form (`form=`), so picking needs no JavaScript; the database does a
// batch of one agency, at most 100 rows, whole or not at all. Nothing moves money (rule 6).
export default async function AdminSettlementsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const query = parseSettlementQuery(await searchParams);
  const supabase = await createClient();
  const [{ rows, total, totalAmountPiasters }, options, open, payTo] = await Promise.all([
    listSettlements(supabase, query),
    filterOptions(supabase),
    openSettlements(supabase),
    payoutDetailsByAgency(supabase),
  ]);
  const owed = owedTotals(open);
  const requested = await openRequestReferences(
    supabase,
    rows.map((row) => row.reference),
  );
  const t = await getTranslations({ locale: "en", namespace: "admin.ops.settlements" });
  const tSettlement = await getTranslations({ locale: "en", namespace: "admin.ops.settlement" });
  const agencyName = options.agencies.find((agency) => agency.id === query.agency)?.name;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: CAIRO_TIME_ZONE }).format(new Date());
  const linkQuery = Object.fromEntries(
    Object.entries({
      status: query.status,
      agency: query.agency,
      from: query.from,
      to: query.to,
    }).filter((entry): entry is [string, string] => entry[1] !== null),
  );
  const cell = "px-4 py-3 align-top";

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </header>

      <section aria-label={t("summary.label")} className="grid gap-4 sm:grid-cols-3">
        {(
          [
            ["now", owed.owedNow, "ELIGIBLE"],
            ["upcoming", owed.upcoming, "NOT_ELIGIBLE"],
            ["held", owed.held, "HELD"],
          ] as const
        ).map(([key, sum, status]) => (
          <Link
            key={key}
            href={{ pathname: "/admin/settlements", query: { status } }}
            className="flex flex-col gap-1 rounded-card bg-surface p-4 shadow-card hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span className="text-small font-semibold text-ink-muted">{t(`summary.${key}`)}</span>
            <span className="text-body font-bold text-ink tabular-nums">
              {t("summary.line", { amount: formatEgp(sum.amount, "en"), count: sum.count })}
            </span>
          </Link>
        ))}
      </section>

      <form
        // Keyed by the query: the summary cards link here with another status on the client, and
        // the uncontrolled boxes would keep their old values.
        key={JSON.stringify(query)}
        method="get"
        className="grid gap-4 rounded-card bg-surface p-5 shadow-card sm:grid-cols-2 lg:grid-cols-5"
      >
        <SelectField label={t("status")} name="status" defaultValue={query.status}>
          <option value="all">{t("all")}</option>
          {SETTLEMENT_STATUSES.map((status) => (
            <option key={status} value={status}>
              {tSettlement(`statuses.${status}`)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t("agency")} name="agency" defaultValue={query.agency ?? ""}>
          <option value="">{t("any")}</option>
          {options.agencies.map((agency) => (
            <option key={agency.id} value={agency.id}>
              {agency.name}
            </option>
          ))}
        </SelectField>
        <Field label={t("from")} name="from" type="date" defaultValue={query.from ?? ""} />
        <Field label={t("to")} name="to" type="date" defaultValue={query.to ?? ""} />
        <div className="flex items-end">
          <button type="submit" className={buttonClasses("secondary")}>
            {t("filter")}
          </button>
        </div>
      </form>

      {agencyName && query.agency && (
        <section
          aria-labelledby="settlements-pay-to"
          className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card"
        >
          <h2 id="settlements-pay-to" className="text-h2 font-bold text-ink">
            {t("payTo", { agency: agencyName })}
          </h2>
          <PayoutBlock details={payTo.get(query.agency)} />
        </section>
      )}
      {agencyName && (
        <p className="text-body font-semibold text-ink">
          {t("total", {
            status: query.status === "all" ? t("all") : tSettlement(`statuses.${query.status}`),
            agency: agencyName,
            amount: formatEgp(totalAmountPiasters, "en"),
            count: total,
          })}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 text-body text-ink-muted">
          {t("empty")}
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-card bg-surface shadow-card">
            <table className="w-full min-w-[78rem] text-start text-small">
              <thead className="border-b border-ink-muted/20 text-ink-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-semibold">
                    <span className="sr-only">{t("selectAll")}</span>
                  </th>
                  {(
                    [
                      "reference",
                      "agency",
                      "trip",
                      "departure",
                      "gross",
                      "commission",
                      "amount",
                      "status",
                      "eligible",
                      "payout",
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
                    <td className={cell}>
                      <input
                        type="checkbox"
                        name="ids"
                        value={row.id}
                        form={FORM_ID}
                        aria-label={t("select", { reference: row.reference })}
                        className="size-5 accent-primary"
                      />
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      <Link
                        href={`/admin/bookings/${row.reference}`}
                        className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {row.reference}
                      </Link>
                    </td>
                    <td className={`${cell} max-w-60 min-w-52`}>
                      <span dir="auto" className="block font-semibold">
                        {row.agencyName}
                      </span>
                      {/* With one agency picked, the card above the list says it once. */}
                      {!query.agency && <PayoutCell details={payTo.get(row.agencyId)} />}
                    </td>
                    <td className={cell} lang="en" dir="auto">
                      {row.tripTitle}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {formatDepartureDateTime(row.departsAt)}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {formatEgp(row.grossPiasters, "en")}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {formatEgp(row.commissionPiasters, "en")}
                    </td>
                    <td className={`${cell} whitespace-nowrap font-semibold`}>
                      {formatEgp(row.amountPiasters, "en")}
                    </td>
                    <td className={cell}>
                      <StatusBadge tone={SETTLEMENT_TONES[row.status] ?? "neutral"}>
                        {tSettlement(`statuses.${row.status as "HELD"}`)}
                      </StatusBadge>
                      {row.holdReason && (
                        <span className="mt-1 block text-ink-muted" lang="en" dir="auto">
                          {row.holdReason}
                        </span>
                      )}
                      {requested.has(row.reference) && (
                        <span className="mt-1 block font-semibold text-danger">
                          {tSettlement("cancellationRequested")}
                        </span>
                      )}
                      {row.bookingRefundedAt &&
                        (row.status === "PROCESSING" || row.status === "SETTLED") && (
                          <span className="mt-1 block font-semibold text-danger">
                            {tSettlement("refundedAfterPayout")}
                          </span>
                        )}
                    </td>
                    <td className={`${cell} whitespace-nowrap text-ink-muted`}>
                      {formatCairo(row.eligibleAt)}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {row.payoutReference && row.paidOn
                        ? `${row.payoutReference}, ${row.paidOn}`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {/* Always mounted: once applied, the refreshed list may no longer show the rows (the status
          filter drops them), and the form must keep showing its result. Hidden when it renders nothing. */}
      <section
        aria-label={tSettlement("apply")}
        className="rounded-card bg-surface p-5 shadow-card empty:hidden"
      >
        <SettlementActionForm formId={FORM_ID} today={today} empty={rows.length === 0} />
      </section>
      <Pagination page={query.page} total={total} path="/admin/settlements" query={linkQuery} />
    </div>
  );
}
