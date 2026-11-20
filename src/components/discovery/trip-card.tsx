import Image from "next/image";
import { CompareToggle } from "@/components/compare/compare-toggle";
import { getTranslations } from "next-intl/server";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { PriceEstimate } from "@/components/fx/price-estimate";
import { CalendarIcon, ChevronEndIcon, ClockIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { dateLine, formatCardDate, type NextDeparture } from "@/lib/discovery/cards";
import { agencyDisplayName } from "@/lib/discovery/home";
import { type ListingTrip, priceUnit } from "@/lib/discovery/listing";
import { durationMessage, formatEgp, formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";

// One trip in a list (spec 0005 AC-2, AC-3): cover, Featured mark, destination and agency, title,
// duration, the EGP price with its unit and the on site fees line, and the next open date with real
// seats. The whole card is one link (the title's link stretches over it). Facts only: no rating,
// booked count, or wishlist (rule 2). The plain Verified Provider mark sits in the agency line, never
// on the image corner (spec 0006 slice 08b, AC-18).

// Trip content is English (Q20); it reads correctly inside Arabic pages with these attributes.
const CONTENT = { lang: "en", dir: "auto" } as const;

export type TripCardProps = {
  trip: ListingTrip;
  next: NextDeparture | undefined;
  /** The dates call failed: show no date line instead of a false "No dates available yet". */
  datesUnavailable?: boolean;
  locale: AppLocale;
  /** `sizes` for the cover, matching the column the card sits in. */
  sizes: string;
  /** The first cards of a page load eagerly; only the very first is preloaded (AC-2). */
  loading: "eager" | "lazy";
  preload?: boolean;
  headingLevel?: "h2" | "h3";
  /** Extra classes for the card (a fixed width inside a scrolling row). */
  className?: string;
};

export async function TripCard({
  trip,
  next,
  datesUnavailable = false,
  locale,
  sizes,
  loading,
  preload = false,
  headingLevel = "h3",
  className = "",
}: TripCardProps) {
  const t = await getTranslations({ locale, namespace: "discovery.card" });
  const tDuration = await getTranslations({ locale, namespace: "trip.duration" });
  const Heading = headingLevel;
  const duration = durationMessage(
    {
      duration_hours: trip.durationHours,
      duration_days: trip.durationDays,
      duration_nights: trip.durationNights,
    },
    locale,
  );
  const line = dateLine(next);

  return (
    <article
      className={`group relative flex flex-col overflow-hidden rounded-card bg-surface shadow-card has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary ${className}`}
    >
      <div className="relative aspect-[4/3] bg-sand/40">
        {trip.cover && (
          <Image
            src={mediaUrl(trip.cover.path)}
            alt={trip.cover.caption ?? trip.title}
            fill
            sizes={sizes}
            loading={loading}
            preload={preload}
            fetchPriority={preload ? "high" : undefined}
            className="object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.02]"
          />
        )}
        <CompareToggle
          slug={trip.slug}
          title={trip.title}
          tripId={trip.id}
          source="card"
          className="absolute end-2 top-2 z-10"
        />
        {trip.isFeatured && (
          <span className="absolute start-3 top-3 rounded-control bg-accent px-2 py-0.5 text-small font-semibold text-ink">
            {t("featured")}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <p className="text-small text-ink-muted">
          <span {...CONTENT}>{trip.destination.name}</span>
          <span aria-hidden="true"> · </span>
          <span lang={locale === "ar" && trip.agency.nameAr ? "ar" : "en"} dir="auto">
            {agencyDisplayName(trip.agency, locale)}
          </span>
          {trip.agency.verifiedAt && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="inline-block">
                <VerifiedBadge locale={locale} />
              </span>
            </>
          )}
        </p>
        <Heading className="line-clamp-2 text-body font-semibold text-ink">
          <Link
            href={`/trips/${trip.slug}`}
            className="rounded-control after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
            {...CONTENT}
          >
            {trip.title}
          </Link>
        </Heading>
        {duration && (
          <p className="flex items-center gap-1.5 text-small text-ink-muted">
            <ClockIcon className="size-4" />
            {tDuration(duration.key, duration.values)}
          </p>
        )}

        <div className="mt-auto flex flex-col gap-1 pt-2">
          <p className="text-body text-ink">
            <span className="font-bold">{formatEgp(trip.pricePiasters, locale)}</span>{" "}
            <span className="text-small text-ink-muted">{t(priceUnit(trip))}</span>
          </p>
          <PriceEstimate piasters={trip.pricePiasters} locale={locale} />
          {trip.hasMandatoryFees && <p className="text-small text-ink-muted">{t("fees")}</p>}
          {!datesUnavailable && (
            <p className="flex items-center gap-1.5 text-small">
              <CalendarIcon className="size-4 text-ink-muted" />
              {line.kind === "next" ? (
                <span className="text-ink">
                  {t("nextDate", { date: formatCardDate(line.departsAt, locale) })}
                  <span aria-hidden="true"> · </span>
                  <span className={line.low ? "font-semibold text-danger" : "text-ink-muted"}>
                    {line.low
                      ? t("seatsLow", {
                          count: line.seats,
                          seats: formatNumber(line.seats, locale),
                        })
                      : t("seatsAvailable", {
                          count: line.seats,
                          seats: formatNumber(line.seats, locale),
                        })}
                  </span>
                </span>
              ) : (
                <span className="text-ink-muted">
                  {line.kind === "soldOut" ? t("soldOut") : t("noDates")}
                </span>
              )}
            </p>
          )}
          <span
            aria-hidden="true"
            className="mt-2 inline-flex items-center gap-1 text-small font-semibold text-primary"
          >
            {t("viewTrip")}
            <ChevronEndIcon className="size-4" />
          </span>
        </div>
      </div>
    </article>
  );
}
