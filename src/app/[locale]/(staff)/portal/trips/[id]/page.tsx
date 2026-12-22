import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PortalPagination } from "@/components/portal/portal-pagination";
import { portalTable as tbl } from "@/components/portal/portal-table";
import { PortalSeatEditor, SeatEditorNotices } from "@/components/portal/seat-editor";
import { buttonClasses } from "@/components/ui/button";
import { ChevronStartIcon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { staffPageRedirect } from "@/lib/auth/access";
import { getStaffSession } from "@/lib/auth/session";
import { requirePortalPage } from "@/lib/portal/session";
import { isUnlimitedAvailable } from "@/lib/departures/seats";
import { formatDepartureDateTime } from "@/lib/departures/time";
import type { SearchParams } from "@/lib/discovery/params";
import { parseTripPageParams, parseUuid, tripPageQuery } from "@/lib/portal/params";
import { loadPortalDepartures, loadPortalTrips, type PortalDeparture } from "@/lib/portal/queries";
import { localePath } from "@/lib/site";
import { formatNumber } from "@/lib/trips/format";

type Props = {
  params: Promise<{ locale: AppLocale; id: string }>;
  searchParams: Promise<SearchParams>;
};

/** AC-5: the trip only when the id is one of the agency's own trips (drafts too, owner 2026-12-11). */
async function ownTrip(rawId: string) {
  const id = parseUuid(rawId);
  if (!id) return null;
  return (await loadPortalTrips()).find((trip) => trip.id === id) ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, id } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  // Only an active agency reads its trips; anyone else gets the plain title (and the layout redirects).
  if (staffPageRedirect(await getStaffSession(), "portal", locale)) {
    return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
  }
  const trip = await ownTrip(id);
  return {
    title: `${trip ? trip.title : t("notFound.title")} · ${t("metaTitle")} · ${brand.name[locale]}`,
  };
}

// Spec 0007 AC-5 to AC-7: a trip's departures with live seats; the upcoming ones carry the seat
// editor, the past and cancelled ones are read only.
export default async function PortalTripPage({ params, searchParams }: Props) {
  const { locale, id: rawId } = await params;
  setRequestLocale(locale);
  await requirePortalPage(locale);
  const trip = await ownTrip(rawId);
  if (!trip) notFound();

  const state = parseTripPageParams(await searchParams);
  const page = await loadPortalDepartures(
    { tripId: trip.id, past: state.view === "past" },
    state.page,
  );
  const basePath = `/portal/trips/${trip.id}`;
  if (page.outOfRange) {
    redirect(`${localePath(locale, basePath)}${tripPageQuery({ ...state, page: page.lastPage })}`);
  }

  const t = await getTranslations({ locale, namespace: "portal" });
  const views = [
    { view: "upcoming", label: t("trip.upcoming") },
    { view: "past", label: t("trip.past") },
  ] as const;
  const past = state.view === "past";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/portal/trips"
          className="inline-flex min-h-11 items-center gap-1 self-start rounded-control text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronStartIcon className="size-4" />
          {t("trip.back")}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 dir="auto" className="text-h1 font-bold text-primary md:text-h1-lg">
            {trip.title}
          </h1>
          <StatusBadge tone={trip.status === "published" ? "success" : "warning"}>
            {t(`trips.status.${trip.status}`)}
          </StatusBadge>
        </div>
        <p className="text-small text-ink-muted">{t("seats.heldNote")}</p>
        <div>
          <Link href={`${basePath}/edit`} className={buttonClasses("secondary")}>
            {t("trips.edit")}
          </Link>
        </div>
      </div>

      <nav aria-label={t("trip.viewsLabel")}>
        <ul className="flex flex-wrap gap-2">
          {views.map((item) => {
            const current = item.view === state.view;
            return (
              <li key={item.view}>
                <Link
                  href={`${basePath}${tripPageQuery({ view: item.view, page: 1 })}`}
                  aria-current={current ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    current
                      ? "border-primary bg-primary text-surface"
                      : "border-ink-muted/40 bg-surface text-primary hover:bg-primary/5"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <SeatEditorNotices>
        {page.rows.length === 0 ? (
          <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 text-body text-ink-muted">
            {past ? t("trip.noPast") : t("trip.noUpcoming")}
          </p>
        ) : (
          <div className={tbl.frame}>
            <table className={tbl.table}>
              <thead className={tbl.head}>
                <tr>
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
                  <th scope="col" className={tbl.th}>
                    {t("columns.bookings")}
                  </th>
                  {!past && (
                    <th scope="col" className={tbl.th}>
                      {t("columns.seats")}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className={tbl.body}>
                {page.rows.map((departure) => (
                  <DepartureRow
                    key={departure.id}
                    departure={departure}
                    past={past}
                    locale={locale}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SeatEditorNotices>

      <PortalPagination
        current={page.page}
        lastPage={page.lastPage}
        hrefFor={(p) => `${basePath}${tripPageQuery({ ...state, page: p })}`}
        locale={locale}
      />
    </div>
  );
}

async function DepartureRow({
  departure,
  past,
  locale,
}: {
  departure: PortalDeparture;
  past: boolean;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "portal" });
  const n = (value: number) => formatNumber(value, locale);
  const when = formatDepartureDateTime(departure.departsAt, locale);
  const bookings = t("trip.bookingsCount", {
    count: departure.bookingCount,
    countText: n(departure.bookingCount),
  });

  return (
    <tr className={tbl.row} data-departure={departure.id}>
      <td className={tbl.titleCell}>
        <span className="flex flex-wrap items-center gap-2">
          <span>
            {when} <span className="text-small font-normal text-ink-muted">({t("egyptTime")})</span>
          </span>
          {past && (
            <StatusBadge tone="neutral">
              {departure.status === "cancelled" ? t("trip.cancelled") : t("trip.departed")}
            </StatusBadge>
          )}
        </span>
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
      <td data-label={t("seats.available")} className={`${tbl.cell} ${tbl.number} font-semibold`}>
        {isUnlimitedAvailable(departure.available) ? t("seats.unlimited") : n(departure.available)}
      </td>
      <td data-label={t("columns.bookings")} className={tbl.cell}>
        {departure.bookingCount > 0 ? (
          <Link
            href={`/portal/bookings?departure=${departure.id}`}
            className="inline-flex min-h-11 items-center rounded-control font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {bookings}
          </Link>
        ) : (
          <span className="text-ink-muted">{bookings}</span>
        )}
      </td>
      {!past && (
        <td data-label={t("columns.seats")} className={tbl.wideCell}>
          <PortalSeatEditor
            departureId={departure.id}
            allocated={departure.allocated}
            confirmed={departure.confirmed}
            held={departure.held}
            dateLabel={when}
          />
        </td>
      )}
    </tr>
  );
}
