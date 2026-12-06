import Image from "next/image";
import { CompareToggle } from "@/components/compare/compare-toggle";
import { getTranslations } from "next-intl/server";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { PriceEstimate } from "@/components/fx/price-estimate";
import { CalendarIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { dateLine, formatCardDate, type NextDeparture } from "@/lib/discovery/cards";
import { agencyDisplayName } from "@/lib/discovery/home";
import { destinationName, tripText } from "@/lib/discovery/localized";
import { type ListingTrip, priceUnit } from "@/lib/discovery/listing";
import { durationMessage, formatEgp, formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";

// One trip in a list (spec 0005 AC-2, AC-3): cover, Featured mark, destination and agency, title,
// duration, the EGP price with its unit and the on site fees line, and the next open date with real
// seats. The whole card is one link (the title's link stretches over it). Facts only: no rating,
// booked count, or wishlist (rule 2). The plain Verified Provider mark sits in the agency line, never
// on the image corner (spec 0006 slice 08b, AC-18). Look (spec 0013): a `muted` card with the photo
// inset in `rounded-media`, a butter Featured pill, the price in the display face; the card lifts 2px
// and the photo scales on hover (motion-safe only).

// Trip text is English unless an admin set the Arabic form (spec 0018 AC-12, `tripText`); each block
// carries the language of the text it shows, so it reads correctly inside either page.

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
  // Spec 0018 AC-12: the Arabic title, summary, and destination name on Arabic pages where set.
  const text = tripText(trip, locale);
  const place = destinationName(trip.destination, locale);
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
    // Spec 0013: the reference's tour card (its export): muted ground, 30px corners, the photo full width on
    // top with a white category pill 30px from its corner, a 30px body with 24px gaps, a dashed line,
    // and the price row with a dark duration pill. Leal's facts (agency, fees, next date and seats)
    // sit in the body; the title's link covers the card.
    <article
      className={`group relative flex min-h-132.5 flex-col justify-between overflow-hidden rounded-card bg-muted transition-transform duration-300 motion-safe:hover:-translate-y-0.5 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary ${className}`}
    >
      <div>
        <div className="relative aspect-[1.236] overflow-hidden rounded-b-card bg-surface">
          {trip.cover && (
            <Image
              src={mediaUrl(trip.cover.path)}
              alt={trip.cover.caption ?? text.title.text}
              fill
              sizes={sizes}
              loading={loading}
              preload={preload}
              fetchPriority={preload ? "high" : undefined}
              className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
            />
          )}
          {/* The compare bar keeps the English title it stores (spec 0018 follow up). */}
          <CompareToggle
            slug={trip.slug}
            title={trip.title}
            tripId={trip.id}
            source="card"
            className="absolute end-5 top-5 z-10 md:end-7.5 md:top-7.5"
          />
          <div className="absolute inset-x-5 bottom-5 z-2 flex flex-wrap items-center gap-2.5 md:inset-x-7.5 md:bottom-7.5">
            <span
              lang={place.lang}
              dir="auto"
              className="rounded-pill bg-surface px-3 pt-1 pb-0.75 text-small leading-tight text-ink"
            >
              {place.text}
            </span>
            {trip.isFeatured && (
              <span className="rounded-pill bg-butter px-3 pt-1 pb-0.75 text-small leading-tight text-ink">
                {t("featured")}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3 p-5 md:p-7.5">
          <Heading className="line-clamp-2 font-display text-h3 font-semibold tracking-display text-balance text-ink">
            <Link
              href={`/trips/${trip.slug}`}
              className="rounded-control after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
              lang={text.title.lang}
              dir="auto"
            >
              {text.title.text}
            </Link>
          </Heading>
          {text.summary && (
            <p
              lang={text.summary.lang}
              dir="auto"
              className="line-clamp-2 text-body text-ink-muted"
            >
              {text.summary.text}
            </p>
          )}
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-muted">
            <span lang={locale === "ar" && trip.agency.nameAr ? "ar" : "en"} dir="auto">
              {agencyDisplayName(trip.agency, locale)}
            </span>
            {trip.agency.verifiedAt && <VerifiedBadge locale={locale} />}
          </p>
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
        </div>
      </div>

      <div className="flex flex-col gap-4 px-5 pb-5 md:gap-6 md:px-7.5 md:pb-7.5">
        <span aria-hidden="true" className="h-px w-full border-t border-dashed border-ink/30" />
        <div className="flex items-end justify-between gap-2.5">
          <p className="flex flex-wrap items-end gap-1">
            <span className="font-display text-h3 font-semibold tracking-display text-ink">
              {formatEgp(trip.pricePiasters, locale)}
            </span>
            <span className="pb-1 text-small text-ink">{t(priceUnit(trip))}</span>
          </p>
          {duration && (
            <span className="shrink-0 rounded-pill bg-primary/10 px-3 pt-1 pb-0.75 text-small leading-tight text-primary">
              {tDuration(duration.key, duration.values)}
            </span>
          )}
        </div>
        <PriceEstimate piasters={trip.pricePiasters} locale={locale} />
        {trip.hasMandatoryFees && (
          <p className="-mt-2 text-small text-ink-muted md:-mt-4">{t("fees")}</p>
        )}
      </div>
    </article>
  );
}
