import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requirePortalPage } from "@/lib/portal/session";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { loadPortalTrips, type PortalTrip } from "@/lib/portal/queries";
import { createClient } from "@/lib/supabase/server";
import { formatEgp, formatNumber } from "@/lib/trips/format";
import { loadTripFlags, type TripFlag } from "@/lib/trips/standard/review-queries";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("trips.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0007 AC-4: the agency's trips by title; owner 2026-12-11: drafts too, and the agency creates
// and edits its own trips.
export default async function PortalTrips({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePortalPage(locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  const [trips, flags] = await Promise.all([
    loadPortalTrips(),
    loadTripFlags(await createClient()),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("trips.heading")}</h1>
        <p className="max-w-prose text-body text-ink-muted">
          {t("trips.intro", { brand: brand.name[locale] })}
        </p>
        <div>
          <Link href="/portal/trips/new" className={buttonClasses("primary")}>
            {t("trips.new")}
          </Link>
        </div>
      </div>

      {trips.length === 0 ? (
        <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-6 text-body text-ink-muted">
          {t("trips.empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {trips.map((trip) => (
            <li key={trip.id}>
              <TripRow trip={trip} flag={flags.get(trip.id) ?? null} locale={locale} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

async function TripRow({
  trip,
  flag,
  locale,
}: {
  trip: PortalTrip;
  flag: TripFlag | null;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "portal.trips" });
  const price = (piasters: number) => formatEgp(piasters, locale);

  return (
    <article className="flex flex-col gap-3 rounded-card bg-surface p-4 shadow-card sm:flex-row sm:items-start sm:justify-between sm:p-6">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-h3 font-bold text-ink">
            <Link
              href={`/portal/trips/${trip.id}`}
              dir="auto"
              className="rounded-control underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {trip.title}
            </Link>
          </h2>
          <StatusBadge
            tone={
              trip.status === "published"
                ? "success"
                : trip.status === "draft"
                  ? "neutral"
                  : "warning"
            }
          >
            {t(`status.${trip.status}`)}
          </StatusBadge>
          {flag && <StatusBadge tone="warning">{t(flag)}</StatusBadge>}
        </div>
        <p className="text-body text-ink-muted">{trip.destinationName}</p>
        {trip.pricePiasters !== null && (
          <p className="text-body text-ink">
            {trip.childPricePiasters !== null
              ? t("perAdult", { price: price(trip.pricePiasters) })
              : t("perPerson", { price: price(trip.pricePiasters) })}
            {trip.childPricePiasters !== null && trip.childMaxAge !== null && (
              <span className="block text-small text-ink-muted">
                {t("children", {
                  age: formatNumber(trip.childMaxAge, locale),
                  price: price(trip.childPricePiasters),
                })}
              </span>
            )}
          </p>
        )}
        <p className="text-small text-ink-muted">
          {trip.nextDepartsAt
            ? t("nextDate", { date: formatDepartureDateTime(trip.nextDepartsAt, locale) })
            : t("noUpcoming")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-col sm:items-stretch">
        <Link href={`/portal/trips/${trip.id}/edit`} className={buttonClasses("primary")}>
          {t("edit")}
        </Link>
        <Link href={`/portal/trips/${trip.id}`} className={buttonClasses("secondary")}>
          {t("departures")}
        </Link>
        {trip.status === "published" && (
          <Link href={`/trips/${trip.slug}`} className={buttonClasses("secondary")}>
            {t("viewOnSite")}
          </Link>
        )}
      </div>
    </article>
  );
}
