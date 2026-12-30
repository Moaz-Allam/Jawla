import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { portalTable as tbl } from "@/components/portal/portal-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requirePortalPage } from "@/lib/portal/session";
import { isUnlimitedAvailable } from "@/lib/departures/seats";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { bookingStatusKey, bookingStatusTone } from "@/lib/portal/labels";
import { logger } from "@/lib/observability/logger";
import { loadPortalBookings, loadPortalDepartures } from "@/lib/portal/queries";
import { reviewsEnabled, unrepliedReviewCount } from "@/lib/reviews/queries";
import { createClient } from "@/lib/supabase/server";
import { formatNumber } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("dashboard.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

const sectionLink =
  "inline-flex min-h-11 items-center rounded-control px-1 text-body font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

// Spec 0007 AC-3: the next departures with live seats and the latest confirmed bookings, without
// contact details, totals, charts, or money.
export default async function PortalDashboard({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requirePortalPage(locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  const [departures, bookings, unreplied] = await Promise.all([
    loadPortalDepartures({}, 1, platform.portalDashboardItems),
    loadPortalBookings({ view: "recent" }, 1, platform.portalDashboardItems),
    // Spec 0022 AC-10: agencies get no email per review; the dashboard says how many wait.
    // A failed read leaves the line out; the dashboard never fails for it.
    reviewsEnabled()
      .then(async (on) => (on ? unrepliedReviewCount(await createClient()) : null))
      .catch((error: unknown) => {
        logger.warn("portal.review_count_failed", {
          error: error instanceof Error ? error.message : "unknown",
        });
        return null;
      }),
  ]);
  const n = (value: number) => formatNumber(value, locale);

  return (
    <div className="flex flex-col gap-10">
      <h1 className="text-h1 font-bold text-primary md:text-h1-lg">
        {t("welcome", { name: staff.displayName })}
      </h1>

      {unreplied !== null && (
        <p className="text-body text-ink">
          <Link href="/portal/reviews?filter=unreplied" className={sectionLink}>
            {t("reviews.unreplied", { count: unreplied, number: n(unreplied) })}
          </Link>
        </p>
      )}

      <section aria-labelledby="portal-next-departures" className="flex flex-col gap-3">
        <h2 id="portal-next-departures" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("dashboard.nextDepartures")}
        </h2>
        {departures.rows.length === 0 ? (
          <p className="text-body text-ink-muted">{t("dashboard.noDepartures")}</p>
        ) : (
          <div className={tbl.frame}>
            <table className={tbl.table}>
              <thead className={tbl.head}>
                <tr>
                  <th scope="col" className={tbl.th}>
                    {t("columns.trip")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("columns.departure")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("seats.allocated")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("seats.confirmed")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("seats.held")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("seats.available")}
                  </th>
                </tr>
              </thead>
              <tbody className={tbl.body}>
                {departures.rows.map((departure) => (
                  <tr key={departure.id} className={tbl.row}>
                    <td className={tbl.titleCell}>
                      <Link
                        href={
                          departure.customRequestId
                            ? `/portal/custom-trips/${departure.customRequestId}`
                            : `/portal/trips/${departure.tripId}`
                        }
                        dir="auto"
                        className="inline-flex min-h-11 items-center rounded-control text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        {departure.tripTitle}
                      </Link>
                    </td>
                    <td data-label={t("columns.departure")} className={tbl.cell}>
                      {formatDepartureDateTime(departure.departsAt, locale)}
                    </td>
                    <td data-label={t("seats.allocated")} className={`${tbl.cell} ${tbl.number}`}>
                      {n(departure.allocated)}
                    </td>
                    <td data-label={t("seats.confirmed")} className={`${tbl.cell} ${tbl.number}`}>
                      {n(departure.confirmed)}
                    </td>
                    <td data-label={t("seats.held")} className={`${tbl.cell} ${tbl.number}`}>
                      {n(departure.held)}
                    </td>
                    <td
                      data-label={t("seats.available")}
                      className={`${tbl.cell} ${tbl.number} font-semibold`}
                    >
                      {isUnlimitedAvailable(departure.available)
                        ? t("seats.unlimited")
                        : n(departure.available)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div>
          <Link href="/portal/trips" className={sectionLink}>
            {t("dashboard.allTrips")}
          </Link>
        </div>
      </section>

      <section aria-labelledby="portal-recent-bookings" className="flex flex-col gap-3">
        <h2 id="portal-recent-bookings" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("dashboard.recentBookings")}
        </h2>
        {bookings.rows.length === 0 ? (
          <p className="text-body text-ink-muted">{t("dashboard.noBookings")}</p>
        ) : (
          <div className={tbl.frame}>
            <table className={tbl.table}>
              <thead className={tbl.head}>
                <tr>
                  <th scope="col" className={tbl.th}>
                    {t("columns.reference")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("columns.trip")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("columns.departure")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("columns.travelers")}
                  </th>
                  <th scope="col" className={tbl.th}>
                    {t("columns.status")}
                  </th>
                </tr>
              </thead>
              <tbody className={tbl.body}>
                {bookings.rows.map((booking) => (
                  <tr key={booking.reference} className={tbl.row}>
                    <td className={tbl.titleCell}>
                      <span dir="ltr" className="whitespace-nowrap">
                        {booking.reference}
                      </span>
                    </td>
                    <td data-label={t("columns.trip")} className={tbl.cell}>
                      <span dir="auto">{booking.tripTitle}</span>
                    </td>
                    <td data-label={t("columns.departure")} className={tbl.cell}>
                      {formatDepartureDateTime(booking.departsAt, locale)}
                    </td>
                    <td data-label={t("columns.travelers")} className={tbl.cell}>
                      {t("travelers", {
                        adults: booking.adults,
                        children: booking.children,
                        adultsText: n(booking.adults),
                        childrenText: n(booking.children),
                      })}
                    </td>
                    <td data-label={t("columns.status")} className={tbl.cell}>
                      <StatusBadge tone={bookingStatusTone(booking.status)}>
                        {t(`bookings.status.${bookingStatusKey(booking.status)}`, {
                          brand: brand.name[locale],
                        })}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div>
          <Link href="/portal/bookings" className={sectionLink}>
            {t("dashboard.allBookings")}
          </Link>
        </div>
      </section>
    </div>
  );
}
