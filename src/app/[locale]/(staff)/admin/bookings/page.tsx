import { getTranslations, setRequestLocale } from "next-intl/server";
import { Pagination } from "@/components/admin/pagination";
import { buttonClasses } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { bookingsOnCancelledDepartures, pendingRequests } from "@/lib/admin/cancellation-requests";
import {
  BOOKING_FILTER_STATUSES,
  hasBookingFilters,
  parseBookingSearch,
} from "@/lib/admin/operations-params";
import { filterOptions, searchBookings } from "@/lib/admin/operations-queries";
import { requireStaffPage } from "@/lib/auth/session";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";
import { BOOKING_STATUS_TONES } from "../booking-money";

const QUICK_STATUSES = [
  "all",
  "CONFIRMED",
  "COMPLETED",
  "CHECKOUT_HOLD",
  "PAYMENT_PENDING",
  "EXPIRED",
] as const;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Spec 0009 AC-1, AC-2: every booking, newest created first, 50 per page, with a GET filter form that
// works without JavaScript. "Expired" is the database's rule (a hold past its time with no open
// payment); with no status picked, expired holds are left out. The customer field is stripped from
// analytics addresses (AC-14).
export default async function AdminBookingsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const search = parseBookingSearch(await searchParams);
  const supabase = await createClient();
  const [{ rows, total }, options, requests, waiting] = await Promise.all([
    searchBookings(supabase, search),
    filterOptions(supabase),
    pendingRequests(supabase),
    bookingsOnCancelledDepartures(supabase),
  ]);
  const tWaiting = await getTranslations({
    locale: "en",
    namespace: "admin.ops.cancelledDepartures",
  });
  const tRequests = await getTranslations({ locale: "en", namespace: "admin.ops.requests" });
  const t = await getTranslations({ locale: "en", namespace: "admin.ops.bookings" });
  const tStatus = await getTranslations({ locale: "en", namespace: "admin.departure.bookings" });
  const trips = search.agency
    ? options.trips.filter((trip) => trip.agencyId === search.agency)
    : options.trips;

  const query = Object.fromEntries(
    Object.entries({
      reference: search.reference,
      customer: search.customer,
      agency: search.agency,
      trip: search.trip,
      from: search.from,
      to: search.to,
      status: search.status,
    }).filter((entry): entry is [string, string] => entry[1] !== null),
  );
  const cell = "px-4 py-3 align-top";

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </header>

      {/* Owner 2026-12-11: confirmed bookings on cancelled departures wait here for a refund. */}
      {waiting.length > 0 && (
        <section
          aria-labelledby="cancelled-departures"
          className="flex flex-col gap-3 rounded-card border border-danger/40 bg-surface p-5 shadow-card"
        >
          <h2 id="cancelled-departures" className="text-h2 font-bold text-ink md:text-h2-lg">
            {tWaiting("title", { count: waiting.length })}
          </h2>
          <p className="text-small text-ink-muted">{tWaiting("intro")}</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-start text-small">
              <thead className="border-b border-ink-muted/20 text-ink-muted">
                <tr>
                  {(["reference", "trip", "agency", "departure"] as const).map((column) => (
                    <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                      {tWaiting(column)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {waiting.map((booking) => (
                  <tr key={booking.id} className="border-b border-ink-muted/10 last:border-b-0">
                    <td className={`${cell} whitespace-nowrap`}>
                      <Link
                        href={`/admin/bookings/${booking.reference}`}
                        className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {booking.reference}
                      </Link>
                    </td>
                    <td className={cell} lang="en" dir="auto">
                      {booking.tripTitle}
                    </td>
                    <td className={cell} lang="en" dir="auto">
                      {booking.agencyName}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {formatDepartureDateTime(booking.departsAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Spec 0019 AC-14: open cancellation requests, the one waiting longest first. */}
      {requests.length > 0 && (
        <section
          aria-labelledby="open-requests"
          className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card"
        >
          <h2 id="open-requests" className="text-h2 font-bold text-ink md:text-h2-lg">
            {tRequests("listTitle")}
          </h2>
          <p className="text-small text-ink-muted">{tRequests("listIntro")}</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-start text-small">
              <thead className="border-b border-ink-muted/20 text-ink-muted">
                <tr>
                  {(["reference", "trip", "departure", "requested"] as const).map((column) => (
                    <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                      {tRequests(column)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request.id} className="border-b border-ink-muted/10 last:border-b-0">
                    <td className={`${cell} whitespace-nowrap`}>
                      <Link
                        href={`/admin/bookings/${request.reference}`}
                        className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {request.reference}
                      </Link>
                    </td>
                    <td className={cell} lang="en" dir="auto">
                      {request.tripTitle}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {formatDepartureDateTime(request.departsAt)}
                    </td>
                    <td className={`${cell} whitespace-nowrap`}>
                      {formatCairo(request.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Admin dashboard plan: the common statuses one tap away, keeping the other filters. */}
      <nav aria-label={t("quick.label")} className="-mx-1 overflow-x-auto">
        <ul className="flex gap-1 px-1">
          {QUICK_STATUSES.map((status) => {
            const rest = Object.fromEntries(
              Object.entries(query).filter(([key]) => key !== "status"),
            );
            const href = {
              pathname: "/admin/bookings",
              query: status === "all" ? rest : { ...rest, status },
            };
            const current = (search.status ?? "all") === status;
            return (
              <li key={status}>
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current ? "bg-primary text-surface" : "bg-surface text-primary shadow-card"
                  }`}
                >
                  {t(`quick.${status}`)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <form
        // Keyed by the query: a quick status link is a client side navigation, and the uncontrolled
        // boxes would keep their old values (and Filter would then drop the status).
        key={JSON.stringify(query)}
        method="get"
        className="grid gap-4 rounded-card bg-surface p-5 shadow-card sm:grid-cols-2 lg:grid-cols-4"
      >
        <Field
          label={t("reference")}
          hint={t("referenceHint")}
          name="reference"
          defaultValue={search.reference ?? ""}
          autoComplete="off"
          lang="en"
        />
        <div className="ph-no-capture" data-ph-mask>
          <Field
            label={t("customer")}
            hint={t("customerHint")}
            name="customer"
            defaultValue={search.customer ?? ""}
            autoComplete="off"
            maxLength={120}
          />
        </div>
        <SelectField label={t("agency")} name="agency" defaultValue={search.agency ?? ""}>
          <option value="">{t("any")}</option>
          {options.agencies.map((agency) => (
            <option key={agency.id} value={agency.id}>
              {agency.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t("trip")} name="trip" defaultValue={search.trip ?? ""}>
          <option value="">{t("any")}</option>
          {trips.map((trip) => (
            <option key={trip.id} value={trip.id}>
              {trip.title}
            </option>
          ))}
        </SelectField>
        <Field label={t("from")} name="from" type="date" defaultValue={search.from ?? ""} />
        <Field label={t("to")} name="to" type="date" defaultValue={search.to ?? ""} />
        <SelectField label={t("status")} name="status" defaultValue={search.status ?? ""}>
          <option value="">{t("statusDefault")}</option>
          {BOOKING_FILTER_STATUSES.map((status) => (
            <option key={status} value={status}>
              {tStatus(`statuses.${status}`)}
            </option>
          ))}
        </SelectField>
        <div className="flex flex-wrap items-end gap-3">
          <button type="submit" className={buttonClasses("primary")}>
            {t("search")}
          </button>
          {hasBookingFilters(search) && (
            <Link href="/admin/bookings" className={buttonClasses("secondary")}>
              {t("clear")}
            </Link>
          )}
        </div>
      </form>

      <section aria-labelledby="booking-results">
        <h2 id="booking-results" className="mb-3 text-body font-semibold text-ink">
          {t("count", { count: total })}
        </h2>
        {!search.status && <p className="mb-3 text-small text-ink-muted">{t("scopeAll")}</p>}
        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-card border border-dashed border-ink-muted/40 bg-surface p-6">
            <p className="text-body text-ink-muted">{t("empty")}</p>
            {hasBookingFilters(search) && (
              <Link href="/admin/bookings" className={buttonClasses("secondary")}>
                {t("clear")}
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-card bg-surface shadow-card">
            <table className="w-full min-w-[64rem] text-start text-small">
              <thead className="border-b border-ink-muted/20 text-ink-muted">
                <tr>
                  {(
                    [
                      "reference",
                      "trip",
                      "agency",
                      "departure",
                      "travelers",
                      "total",
                      "status",
                      "payment",
                      "created",
                    ] as const
                  ).map((column) => (
                    <th key={column} scope="col" className="px-4 py-3 text-start font-semibold">
                      {t(`columns.${column}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const status = row.expired ? "EXPIRED" : row.status;
                  return (
                    <tr key={row.id} className="border-b border-ink-muted/10 last:border-b-0">
                      <td className={`${cell} whitespace-nowrap`}>
                        <Link
                          href={`/admin/bookings/${row.reference}`}
                          className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          {row.reference}
                        </Link>
                      </td>
                      <td className={cell} lang="en" dir="auto">
                        {row.tripTitle}
                      </td>
                      <td className={cell} dir="auto">
                        {row.agencyName}
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>
                        {formatDepartureDateTime(row.departsAt)}
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>
                        {tStatus("counts", { adults: row.adults, children: row.children })}
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>
                        {formatEgp(row.totalPiasters, "en")}
                      </td>
                      <td className={cell}>
                        <StatusBadge tone={BOOKING_STATUS_TONES[status]}>
                          {tStatus(`statuses.${status}`)}
                        </StatusBadge>
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>
                        {row.latestPaymentStatus
                          ? tStatus(
                              `paymentStatuses.${row.latestPaymentStatus}` as Parameters<
                                typeof tStatus
                              >[0],
                            )
                          : t("noPayment")}
                      </td>
                      <td className={`${cell} whitespace-nowrap text-ink-muted`}>
                        {formatCairo(row.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={search.page} total={total} path="/admin/bookings" query={query} />
      </section>
    </div>
  );
}
