import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PortalPagination } from "@/components/portal/portal-pagination";
import { portalTable as tbl } from "@/components/portal/portal-table";
import { buttonClasses } from "@/components/ui/button";
import { CloseIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { payoutStepOpen } from "@/lib/portal/session";
import { formatDepartureDateTime } from "@/lib/departures/time";
import type { SearchParams } from "@/lib/discovery/params";
import { bookingStatusKey, bookingStatusTone } from "@/lib/portal/labels";
import {
  type BookingFilters,
  bookingsQuery,
  hasBookingFilters,
  parseBookingParams,
} from "@/lib/portal/params";
import {
  loadPortalBookings,
  loadPortalDeparture,
  loadPortalTrips,
  type Page,
  type PortalBooking,
  type PortalDeparture,
} from "@/lib/portal/queries";
import { localePath } from "@/lib/site";
import { formatNumber } from "@/lib/trips/format";
import { cityName } from "@/lib/trips/standard/words";

type Props = { params: Promise<{ locale: AppLocale }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("bookings.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

const EMPTY_PAGE: Page<PortalBooking> = {
  rows: [],
  total: 0,
  page: 1,
  lastPage: 1,
  outOfRange: false,
};

// Spec 0007 AC-8, AC-9: the agency's bookings that were ever confirmed, filtered by a plain GET form
// (works without JavaScript). The lead traveler's name and phone come from the database only inside
// its window; the page never decides that.
export default async function PortalBookings({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requireStaffPage("portal", locale);
  // Spec 0028: the one page that stays open before the payout step, so no traveler is missed.
  const payoutOpen = await payoutStepOpen(staff);
  const raw = await searchParams;
  const trips = await loadPortalTrips();

  // Foreign or unknown ids are dropped silently; a dropped departure brings `when` and `trip` back.
  let filters = parseBookingParams(raw);
  let departure: PortalDeparture | null = null;
  if (filters.departure) {
    departure = await loadPortalDeparture(filters.departure);
    if (!departure) filters = parseBookingParams({ ...raw, departure: undefined });
  }
  if (filters.trip && !trips.some((trip) => trip.id === filters.trip)) {
    filters = { ...filters, trip: null };
  }

  // A typed value that is not a reference is a search with no match, never "no search".
  const page =
    filters.ref.kind === "invalid"
      ? { ...EMPTY_PAGE, page: filters.page, outOfRange: filters.page > 1 }
      : await loadPortalBookings(
          {
            view: filters.when,
            tripId: filters.trip,
            departureId: filters.departure,
            reference: filters.ref.kind === "exact" ? filters.ref.reference : null,
          },
          filters.page,
        );
  if (page.outOfRange) {
    redirect(
      `${localePath(locale, "/portal/bookings")}${bookingsQuery({ ...filters, page: page.lastPage })}`,
    );
  }

  const t = await getTranslations({ locale, namespace: "portal" });
  const filtered = hasBookingFilters(filters);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("bookings.heading")}</h1>
        <p className="max-w-prose text-body text-ink-muted">{t("bookings.intro")}</p>
      </div>

      {payoutOpen && (
        <Notice tone="info">
          {t("payout.banner", { brand: brand.name[locale] })}{" "}
          <Link
            href="/portal/payout"
            className="font-bold text-primary underline underline-offset-4"
          >
            {t("payout.bannerLink")}
          </Link>
        </Notice>
      )}

      <FilterForm
        // Keyed by the filters: Clear is a client side navigation, and the uncontrolled boxes
        // would keep their old values.
        key={JSON.stringify(filters)}
        filters={filters}
        departure={departure}
        trips={trips.map((trip) => ({ id: trip.id, title: trip.title }))}
        locale={locale}
      />

      {page.rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-card border border-dashed border-ink-muted/40 bg-surface p-6">
          <p className="text-body text-ink-muted">
            {filtered ? t("bookings.noMatch") : t("bookings.empty")}
          </p>
          {filtered && (
            <Link href="/portal/bookings" className={buttonClasses("secondary")}>
              {t("bookings.filters.clear")}
            </Link>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <BookingsTable rows={page.rows} locale={locale} />
          <p className="text-small text-ink-muted">
            {t("bookings.contactNote", {
              days: platform.agencyContactDays,
              daysText: formatNumber(platform.agencyContactDays, locale),
            })}
          </p>
        </div>
      )}

      <PortalPagination
        current={page.page}
        lastPage={page.lastPage}
        hrefFor={(p) => `/portal/bookings${bookingsQuery({ ...filters, page: p })}`}
        locale={locale}
      />
    </div>
  );
}

async function FilterForm({
  filters,
  departure,
  trips,
  locale,
}: {
  filters: BookingFilters;
  departure: PortalDeparture | null;
  trips: { id: string; title: string }[];
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "portal.bookings" });
  const control =
    "min-h-11 w-full rounded-control border border-ink-muted bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
  const typedRef =
    filters.ref.kind === "exact"
      ? filters.ref.reference
      : filters.ref.kind === "invalid"
        ? filters.ref.typed
        : "";

  return (
    <form
      method="get"
      action={localePath(locale, "/portal/bookings")}
      aria-label={t("filters.label")}
      className="flex flex-col gap-4 rounded-card bg-surface p-4 shadow-card sm:p-6"
    >
      {departure ? (
        <div className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="departure" value={departure.id} />
          <span className="inline-flex min-h-11 items-center rounded-full bg-sand px-4 text-small font-semibold text-ink">
            {t("departureChip", {
              trip: departure.tripTitle,
              date: formatDepartureDateTime(departure.departsAt, locale),
            })}
          </span>
          <Link
            href={`/portal/bookings${bookingsQuery({ ...filters, departure: null, page: 1 })}`}
            className="inline-flex min-h-11 items-center gap-1 rounded-control px-2 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <CloseIcon className="size-4" />
            {t("removeDeparture")}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-small font-semibold text-ink">
              {t("filters.when")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {(["upcoming", "past"] as const).map((when) => (
                <label
                  key={when}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-ink-muted/40 px-4 text-body has-checked:border-primary has-checked:bg-primary/5 has-checked:font-semibold has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
                >
                  <input
                    type="radio"
                    name="when"
                    value={when}
                    defaultChecked={filters.when === when}
                    className="size-4 accent-primary"
                  />
                  {t(`filters.${when}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="portal-filter-trip" className="text-small font-semibold text-ink">
              {t("filters.trip")}
            </label>
            <select
              id="portal-filter-trip"
              name="trip"
              defaultValue={filters.trip ?? ""}
              className={control}
            >
              <option value="">{t("filters.allTrips")}</option>
              {trips.map((trip) => (
                <option key={trip.id} value={trip.id}>
                  {trip.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5 sm:max-w-sm">
        <label htmlFor="portal-filter-ref" className="text-small font-semibold text-ink">
          {t("filters.ref")}
        </label>
        <input
          id="portal-filter-ref"
          name="ref"
          type="search"
          dir="ltr"
          defaultValue={typedRef}
          maxLength={20}
          autoComplete="off"
          spellCheck={false}
          aria-describedby="portal-filter-ref-hint"
          className={`${control} uppercase placeholder:normal-case`}
        />
        <p id="portal-filter-ref-hint" className="text-small text-ink-muted">
          {t("filters.refHint")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClasses("primary")}>
          {t("filters.apply")}
        </button>
        {hasBookingFilters(filters) && (
          <Link href="/portal/bookings" className={buttonClasses("secondary")}>
            {t("filters.clear")}
          </Link>
        )}
      </div>
    </form>
  );
}

async function BookingsTable({ rows, locale }: { rows: PortalBooking[]; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "portal" });
  const n = (value: number) => formatNumber(value, locale);
  const notShown = <span className="text-ink-muted">{t("bookings.notShown")}</span>;

  return (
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
              {t("columns.adults")}
            </th>
            <th scope="col" className={tbl.th}>
              {t("columns.children")}
            </th>
            <th scope="col" className={tbl.th}>
              {t("columns.status")}
            </th>
            <th scope="col" className={tbl.th}>
              {t("columns.leadName")}
            </th>
            <th scope="col" className={tbl.th}>
              {t("columns.leadPhone")}
            </th>
            <th scope="col" className={tbl.th}>
              {t("columns.extras")}
            </th>
          </tr>
        </thead>
        <tbody className={tbl.body}>
          {rows.map((booking) => (
            <tr key={booking.reference} className={tbl.row} data-reference={booking.reference}>
              <td className={tbl.titleCell}>
                <span dir="ltr" className="whitespace-nowrap">
                  {booking.reference}
                </span>
              </td>
              <td data-label={t("columns.trip")} className={tbl.cell}>
                {booking.customRequestId ? (
                  <Link
                    href={`/portal/custom-trips/${booking.customRequestId}`}
                    dir="auto"
                    className="inline-flex min-h-11 items-center rounded-control font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {booking.tripTitle}
                  </Link>
                ) : (
                  <span dir="auto">{booking.tripTitle}</span>
                )}
              </td>
              <td data-label={t("columns.departure")} className={tbl.cell}>
                {formatDepartureDateTime(booking.departsAt, locale)}
              </td>
              <td data-label={t("columns.adults")} className={`${tbl.cell} ${tbl.number}`}>
                {n(booking.adults)}
              </td>
              <td data-label={t("columns.children")} className={`${tbl.cell} ${tbl.number}`}>
                {n(booking.children)}
              </td>
              <td data-label={t("columns.status")} className={tbl.cell}>
                <StatusBadge tone={bookingStatusTone(booking.status)}>
                  {t(`bookings.status.${bookingStatusKey(booking.status)}`, {
                    brand: brand.name[locale],
                  })}
                </StatusBadge>
              </td>
              <td data-label={t("columns.leadName")} className={tbl.cell}>
                {booking.leadName ? (
                  <span dir="auto" data-ph-mask className="ph-no-capture">
                    {booking.leadName}
                  </span>
                ) : (
                  notShown
                )}
              </td>
              <td data-label={t("columns.leadPhone")} className={tbl.cell}>
                {booking.leadPhone ? (
                  <span
                    dir="ltr"
                    data-ph-mask
                    className="ph-no-capture whitespace-nowrap tabular-nums"
                  >
                    {booking.leadPhone}
                  </span>
                ) : (
                  notShown
                )}
              </td>
              <td data-label={t("columns.extras")} className={tbl.cell}>
                <BookingExtras booking={booking} locale={locale} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Spec 0034: what the agency runs for a booking: its add-ons and how it joins (a pickup's hotel too). */
async function BookingExtras({ booking, locale }: { booking: PortalBooking; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "portal.bookings.extras" });
  const lines = booking.addOns.map((addOn) => (locale === "ar" ? addOn.labelAr : addOn.label));
  // Spec 0035: where these travelers start from, on a trip that leaves from several cities.
  const startsFrom = booking.departureCity ? await cityName(booking.departureCity, locale) : null;
  return (
    <span className="flex flex-col gap-0.5">
      {lines.length > 0 ? (
        lines.map((line, index) => (
          <span key={index} dir="auto">
            {line}
          </span>
        ))
      ) : (
        <span className="text-ink-muted">{t("none")}</span>
      )}
      {booking.joinsBy === "hotel" && (
        <span dir="auto" data-ph-mask className="ph-no-capture">
          {booking.hotelName ? t("pickupFrom", { hotel: booking.hotelName }) : t("pickup")}
        </span>
      )}
      {booking.joinsBy === "meeting" && <span>{t("meeting")}</span>}
      {startsFrom && <span>{t("startsFrom", { city: startsFrom })}</span>}
    </span>
  );
}
