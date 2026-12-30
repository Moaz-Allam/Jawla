import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Names, RequestFacts } from "@/components/custom-trips/request-facts";
import { PortalPagination } from "@/components/portal/portal-pagination";
import { buttonClasses } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link, redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { pageCount, parsePage } from "@/lib/admin/paging";
import {
  type AgencyBooked,
  type AgencyRequest,
  agencyCustomTripsOn,
  loadAgencyBooked,
  loadAgencyRequests,
  loadOfferOutcomes,
  type OfferOutcome,
} from "@/lib/custom-trips/queries";
import { formatDepartureDateTime, formatTripDate } from "@/lib/departures/time";
import type { SearchParams } from "@/lib/discovery/params";
import { bookingStatusKey, bookingStatusTone } from "@/lib/portal/labels";
import { requirePortalPage } from "@/lib/portal/session";
import { formatEgp, formatNumber } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: AppLocale }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("customTrips.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0033 AC-7: the open requests this agency received, with everything the customer asked and nothing
// about who asked (the database function has no such column, rule 3). Each links to the agency's own offer
// for it; "Your offers" keeps those with one, and how its sent offers ended stays 10 days (AC-21). The trips
// travelers booked stay here, also while the feature is off for this agency (AC-25); without any it is a 404.
export default async function PortalCustomTrips({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePortalPage(locale);
  const [on, booked] = await Promise.all([agencyCustomTripsOn(), loadAgencyBooked(locale)]);
  if (!on && booked.length === 0) notFound();
  const t = await getTranslations({ locale, namespace: "portal.customTrips" });
  const tTrips = await getTranslations({ locale, namespace: "customTrips" });
  const tPortal = await getTranslations({ locale, namespace: "portal" });
  if (!on) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <Booked trips={booked} locale={locale} />
      </div>
    );
  }
  const query = await searchParams;
  const page = parsePage(query.page);
  const mine = query.view === "mine";
  const basePath = mine ? "/portal/custom-trips?view=mine" : "/portal/custom-trips";
  const [{ rows, total }, outcomes] = await Promise.all([
    loadAgencyRequests(page, locale, mine),
    loadOfferOutcomes(locale),
  ]);
  // Requests close while a later page is open: an empty one goes back to the first, never "none".
  if (rows.length === 0 && page > 1) redirect({ href: basePath, locale });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="max-w-2xl text-body text-ink-muted">{t("intro")}</p>
        <p>
          <Link
            href="/portal/profile#places"
            className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("placesLink")}
          </Link>
        </p>
      </div>

      {booked.length > 0 && <Booked trips={booked} locale={locale} />}

      <nav aria-label={t("viewsLabel")}>
        <ul className="flex flex-wrap gap-2">
          {[
            { href: "/portal/custom-trips", label: t("open"), current: !mine },
            { href: "/portal/custom-trips?view=mine", label: t("mine"), current: mine },
          ].map((view) => (
            <li key={view.href}>
              <Link
                href={view.href}
                aria-current={view.current ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  view.current
                    ? "border-primary bg-primary text-surface"
                    : "border-ink-muted/40 bg-surface text-primary hover:bg-primary/5"
                }`}
              >
                {view.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-card bg-surface p-5 text-body text-ink shadow-card">
          {t(mine ? "mineNone" : "none")}
        </p>
      ) : (
        <>
          <p className="text-body font-semibold text-ink">
            {t(mine ? "mineCount" : "count", { count: total, number: formatNumber(total, locale) })}
          </p>
          <ul className="flex flex-col gap-4">
            {rows.map((request) => (
              <li key={request.id}>
                <article className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h2 className="text-h2 font-bold text-ink">
                      {request.places.length > 0 ? (
                        <Names items={request.places} />
                      ) : (
                        tTrips("facts.anyPlace")
                      )}
                    </h2>
                    <p className="text-small text-ink-muted">
                      {t("closes")}{" "}
                      <time dateTime={request.closesAt} className="font-semibold text-ink">
                        {formatDepartureDateTime(request.closesAt, locale)}
                      </time>{" "}
                      ({tPortal("egyptTime")})
                    </p>
                  </div>
                  <RequestFacts request={request} locale={locale} budgetInEgp />
                  <OwnOffer request={request} locale={locale} />
                </article>
              </li>
            ))}
          </ul>
          <PortalPagination
            current={page}
            lastPage={pageCount(total, platform.customTrips.portalPageSize)}
            hrefFor={(p) => (p > 1 ? `${basePath}${mine ? "&" : "?"}page=${p}` : basePath)}
            locale={locale}
          />
        </>
      )}

      {outcomes.length > 0 && <Outcomes outcomes={outcomes} locale={locale} />}
    </div>
  );
}

/** The agency's own offer for a request, and the way to it. */
async function OwnOffer({ request, locale }: { request: AgencyRequest; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "portal.customTrips" });
  const { offer } = request;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Link
        href={`/portal/custom-trips/${request.id}`}
        className={buttonClasses(offer?.sent ? "secondary" : "primary", "w-full sm:w-fit")}
      >
        {t(offer ? (offer.sent ? "change" : "finish") : "make")}
      </Link>
      {offer && (
        <p className={`text-body font-semibold ${offer.sent ? "text-success" : "text-ink-muted"}`}>
          {offer.sent && offer.totalPiasters !== null
            ? t("stateSent", { total: formatEgp(offer.totalPiasters, locale) })
            : t("stateDraft")}
        </p>
      )}
    </div>
  );
}

/** AC-18: the custom trips travelers booked with this agency, each linking to the whole trip. */
async function Booked({ trips, locale }: { trips: AgencyBooked[]; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "portal" });
  return (
    <section aria-labelledby="custom-trips-booked" className="flex flex-col gap-3">
      <h2 id="custom-trips-booked" className="text-h2 font-bold text-ink">
        {t("customTrips.booked")}
      </h2>
      <ul className="flex flex-col divide-y divide-ink-muted/15 rounded-card bg-surface px-5 shadow-card">
        {trips.map((trip) => (
          <li key={trip.reference} className="flex flex-col gap-1 py-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <Link
                href={`/portal/custom-trips/${trip.requestId}`}
                dir="auto"
                className="inline-flex min-h-11 items-center text-body font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {trip.title}
              </Link>
              <StatusBadge tone={bookingStatusTone(trip.status)}>
                {t(`bookings.status.${bookingStatusKey(trip.status)}`, {
                  brand: brand.name[locale],
                })}
              </StatusBadge>
            </div>
            <p className="text-small text-ink-muted">
              <span dir="ltr">{trip.reference}</span>
              {" · "}
              <time dateTime={trip.departsAt}>
                {formatDepartureDateTime(trip.departsAt, locale)}
              </time>
              {" · "}
              <span dir="auto">{formatEgp(trip.totalPiasters, locale)}</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** AC-21: one line for each sent offer that was not booked. */
async function Outcomes({ outcomes, locale }: { outcomes: OfferOutcome[]; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "portal.customTrips" });
  const tTrips = await getTranslations({ locale, namespace: "customTrips" });
  return (
    <section aria-labelledby="custom-trips-outcomes" className="flex flex-col gap-3">
      <h2 id="custom-trips-outcomes" className="text-h2 font-bold text-ink">
        {t("outcomesTitle")}
      </h2>
      <ul className="flex flex-col divide-y divide-ink-muted/15 rounded-card bg-surface px-5 shadow-card">
        {outcomes.map((item) => (
          <li key={item.id} className="py-3 text-body text-ink">
            {item.places.length > 0 ? <Names items={item.places} /> : tTrips("facts.anyPlace")}
            {" · "}
            <time dateTime={item.tripDate}>{formatTripDate(item.tripDate, locale)}</time>
            {" · "}
            <span className="text-ink-muted">
              {t(`outcomes.${item.outcome}`, { brand: brand.name[locale] })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
