import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Names, RequestFacts } from "@/components/custom-trips/request-facts";
import { PortalPagination } from "@/components/portal/portal-pagination";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link, redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { pageCount, parsePage } from "@/lib/admin/paging";
import { agencyCustomTripsOn, loadAgencyRequests } from "@/lib/custom-trips/queries";
import { formatDepartureDateTime } from "@/lib/departures/time";
import type { SearchParams } from "@/lib/discovery/params";
import { requirePortalPage } from "@/lib/portal/session";
import { formatNumber } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: AppLocale }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("customTrips.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0033 AC-7: the open requests this agency received, with everything the customer asked and nothing
// about who asked (the database function has no such column, rule 3). A 404 while the feature is off for
// this agency (AC-25).
export default async function PortalCustomTrips({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePortalPage(locale);
  if (!(await agencyCustomTripsOn())) notFound();
  const t = await getTranslations({ locale, namespace: "portal.customTrips" });
  const tTrips = await getTranslations({ locale, namespace: "customTrips" });
  const tPortal = await getTranslations({ locale, namespace: "portal" });
  const page = parsePage((await searchParams).page);
  const { rows, total } = await loadAgencyRequests(page, locale);
  // Requests close while a later page is open: an empty one goes back to the first, never "none".
  if (rows.length === 0 && page > 1) redirect({ href: "/portal/custom-trips", locale });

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

      {rows.length === 0 ? (
        <p className="rounded-card bg-surface p-5 text-body text-ink shadow-card">{t("none")}</p>
      ) : (
        <>
          <p className="text-body font-semibold text-ink">
            {t("count", { count: total, number: formatNumber(total, locale) })}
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
                </article>
              </li>
            ))}
          </ul>
          <PortalPagination
            current={page}
            lastPage={pageCount(total, platform.customTrips.portalPageSize)}
            hrefFor={(p) => (p > 1 ? `/portal/custom-trips?page=${p}` : "/portal/custom-trips")}
            locale={locale}
          />
        </>
      )}
    </div>
  );
}
