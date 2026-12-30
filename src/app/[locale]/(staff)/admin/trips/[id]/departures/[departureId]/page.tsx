import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { platform } from "@/config/platform";
import { Link, redirect } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { requireStaffPage } from "@/lib/auth/session";
import { departureBookings } from "@/lib/bookings/admin-queries";
import { displayStatus } from "@/lib/bookings/status";
import { ABANDONED_DETAILS_RETENTION_DAYS } from "@/lib/bookings/timing";
import { customTripBooking } from "@/lib/custom-trips/booked";
import { adminTripDepartures } from "@/lib/departures/queries";
import { departureIdSchema } from "@/lib/departures/schemas";
import { isUnlimitedAvailable } from "@/lib/departures/seats";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";
import { tripIdSchema } from "@/lib/trips/schemas";

import {
  BOOKING_STATUS_TONES,
  PaymentsList,
  reasonText,
  RefundsList,
} from "../../../../booking-money";

type Props = { params: Promise<{ id: string; departureId: string }> };

// Spec 0004 AC-19, AC-36: one departure's seats and its bookings, newest first, for admins, with
// every payment attempt (status and time) and any refund (status, amount, reason), so an admin can
// answer a tourist. "Expired" is derived from the hold time, never stored. A payment may read
// "not completed" and later "paid" (a verified payment after an expire): each attempt shows its
// latest state. Contacts are masked from recording and analytics.

const countryNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });

const PII = { "data-ph-mask": true, className: "ph-no-capture" } as const;

export default async function DepartureBookingsPage({ params }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const raw = await params;
  const tripId = tripIdSchema.safeParse(raw.id);
  const departureId = departureIdSchema.safeParse(raw.departureId);
  if (!tripId.success || !departureId.success) notFound();

  const supabase = await createClient();
  // Spec 0033: a custom trip's date holds one booking, read on the booking's own page.
  const custom = await customTripBooking(supabase, tripId.data);
  if (custom) redirect({ href: `/admin/bookings/${custom}`, locale: "en" });
  const [trip, departures, bookings] = await Promise.all([
    supabase.from("trips").select("id, title").eq("id", tripId.data).maybeSingle(),
    adminTripDepartures(supabase, tripId.data),
    departureBookings(supabase, departureId.data),
  ]);
  if (trip.error) throw new Error(`Reading the trip failed (${trip.error.code}).`);
  const departure = departures.find((item) => item.id === departureId.data);
  if (!trip.data || !departure) notFound();

  const t = await getTranslations({ locale: "en", namespace: "admin.departure" });
  const now = new Date();
  const cell = "px-4 py-3 align-top";
  const headerCell = "px-4 py-3 text-start font-semibold";

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <Link
          href={`/admin/trips/${trip.data.id}`}
          className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("back")}
        </Link>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">
          {t("title", { when: formatDepartureDateTime(departure.departsAt) })}
        </h1>
        <p className="text-body text-ink-muted" lang="en" dir="auto">
          {trip.data.title}
        </p>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-body">
          {(
            [
              ["allocated", departure.allocated],
              ["confirmed", departure.confirmed],
              ["held", departure.held],
              ["available", departure.available],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="flex items-baseline gap-2">
              <dt className="text-ink-muted">{t(`seats.${key}`)}</dt>
              <dd className="font-semibold text-ink tabular-nums">
                {key === "available" && isUnlimitedAvailable(value) ? t("unlimited") : value}
              </dd>
            </div>
          ))}
        </dl>
      </header>

      <section aria-labelledby="bookings-title" className="flex flex-col gap-4">
        <h2 id="bookings-title" className="text-h2 font-bold text-ink">
          {t("bookings.title")}
        </h2>
        {bookings.length === 0 ? (
          <p className="rounded-card border border-dashed border-ink-muted/40 p-4 text-body text-ink-muted">
            {t("bookings.empty")}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-card border border-ink-muted/20">
            <table className="w-full min-w-[78rem] border-collapse text-body">
              <thead className="border-b border-ink-muted/20 text-small text-ink-muted">
                <tr>
                  <th scope="col" className={headerCell}>
                    {t("bookings.reference")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.status")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.travelers")}
                  </th>
                  <th scope="col" className={`${headerCell} text-end`}>
                    {t("bookings.total")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.payments")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.refund")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.lead")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.contact")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.nationality")}
                  </th>
                  <th scope="col" className={headerCell}>
                    {t("bookings.created")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((booking) => {
                  const status = displayStatus(booking.status, booking.holdExpiresAt, now);
                  const erased = booking.detailsErased ? t("bookings.erased") : "—";
                  return (
                    <tr key={booking.id} className="border-b border-ink-muted/10 last:border-b-0">
                      <td className={`${cell} font-semibold whitespace-nowrap`}>
                        {booking.reference}
                      </td>
                      <td className={cell}>
                        <StatusBadge tone={BOOKING_STATUS_TONES[status]}>
                          {t(`bookings.statuses.${status}`)}
                        </StatusBadge>
                        {booking.cancellationReason && (
                          <span className="mt-1 block text-small text-ink-muted">
                            {t("bookings.cancellationReason", {
                              reason: reasonText(booking.cancellationReason, t),
                            })}
                          </span>
                        )}
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>
                        {t("bookings.counts", {
                          adults: booking.adults,
                          children: booking.children,
                        })}
                      </td>
                      <td className={`${cell} text-end whitespace-nowrap tabular-nums`}>
                        {formatEgp(booking.totalPiasters, "en")}
                      </td>
                      <td className={cell}>
                        <PaymentsList payments={booking.payments} t={t} />
                      </td>
                      <td className={cell}>
                        <RefundsList refunds={booking.refunds} t={t} />
                      </td>
                      <td className={cell}>
                        <span {...PII} dir="auto">
                          {booking.leadName ?? erased}
                        </span>
                      </td>
                      <td className={cell}>
                        {booking.email || booking.phone ? (
                          <span {...PII} className="ph-no-capture flex flex-col gap-0.5">
                            <span className="break-all">{booking.email}</span>
                            <span dir="ltr" className="whitespace-nowrap">
                              {booking.phone}
                            </span>
                          </span>
                        ) : (
                          erased
                        )}
                      </td>
                      <td className={cell}>
                        <span {...PII}>
                          {booking.nationality ? countryNames.of(booking.nationality) : erased}
                        </span>
                      </td>
                      <td className={`${cell} whitespace-nowrap text-small text-ink-muted`}>
                        {formatCairo(booking.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-small text-ink-muted">
          {t("bookings.expiredNote", {
            minutes: platform.holdTtlMinutes,
            days: ABANDONED_DETAILS_RETENTION_DAYS,
          })}
        </p>
      </section>
    </div>
  );
}
