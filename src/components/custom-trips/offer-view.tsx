import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AgencyLogo } from "@/components/agencies/agency-logo";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { RatingLine } from "@/components/reviews/stars";
import { StandardSections } from "@/components/trips/standard-sections";
import { TripGallery } from "@/components/trips/trip-gallery";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { offerDifferences } from "@/lib/custom-trips/compare";
import type { CustomOffer, MyCustomRequest } from "@/lib/custom-trips/queries";
import { formatDepartureTime, formatTripDate } from "@/lib/departures/time";
import type { Rating } from "@/lib/reviews/queries";
import { formatEgp, formatNumber, localeTag } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import { tripWords } from "@/lib/trips/standard/words";
import { BookOffer } from "./book-offer";
import { offerLength, OfferPrice } from "./offer-text";

// One offer as a full trip page (spec 0033 AC-13): the sections of a standard trip, after what matters for
// this request: the total for the group, and where the offer differs from what was asked. A booked custom
// trip reads the same way, for its traveler, its agency, and the admin (AC-18), without a request to
// compare it with and without a button.

export async function OfferView({
  offer,
  request = null,
  rating = null,
  discount = null,
  locale,
}: {
  offer: CustomOffer;
  /** The open request this offer answers; null once it is booked. */
  request?: MyCustomRequest | null;
  rating?: Rating | null;
  /** What a promo code took off, on the traveler's own booking (spec 0032). */
  discount?: ReactNode;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "customTrips.offers" });
  const tTrip = await getTranslations({ locale, namespace: "trip" });
  const { page, agency } = offer;
  const photos = offer.photos.map((photo, index) => ({
    id: photo.id,
    kind: "photo" as const,
    src: mediaUrl(photo.path),
    posterSrc: null,
    width: photo.width,
    height: photo.height,
    alt: t("photo", { title: page.title, number: formatNumber(index + 1, locale) }),
  }));

  return (
    // The plan carries the traveler's own words, so replays mask it like the request.
    <article data-ph-mask className="ph-no-capture">
      <div className="flex flex-col gap-8 px-4 pt-2 pb-16 lg:px-8">
        <div className="flex flex-col gap-2">
          {request && offer.version > 1 && (
            <p className="w-fit rounded-full bg-sky px-3 py-1 text-small font-semibold text-ink">
              {t("updated")}
            </p>
          )}
          <h2 className="font-display text-section font-semibold tracking-display text-ink">
            {page.title}
          </h2>
          <p className="text-body text-ink-muted">
            <time dateTime={offer.date}>{formatTripDate(offer.date, locale)}</time>
            {" · "}
            {await offerLength(Number(offer.answers.nights ?? 0), locale)}
          </p>
        </div>

        <TripGallery items={photos} title={page.title} />

        <div className="grid items-start gap-5 md:grid-cols-2">
          <section aria-label={t("priceTitle")} className="rounded-card bg-muted p-5">
            <OfferPrice offer={offer} locale={locale} large discount={discount} />
            {offer.onTheDayPiasters > 0 && (
              <p className="mt-1 text-small text-ink-muted">{t("dayNote")}</p>
            )}
            {page.notIncluded.some((line) => line.price) && (
              <p className="mt-2">
                <a
                  href="#extra-costs"
                  className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {t("extras")}
                </a>
              </p>
            )}
          </section>
          {request && <Differences offer={offer} request={request} locale={locale} />}
        </div>

        <section aria-label={t("agency")} className="flex items-center gap-4">
          <AgencyLogo name={agency.name} logoPath={agency.logoPath} size="md" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p lang={agency.lang} dir="auto" className="text-body font-semibold text-ink">
              {agency.name}
            </p>
            {(agency.verified || rating) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {agency.verified && <VerifiedBadge locale={locale} />}
                {rating && <RatingLine rating={rating} locale={locale} />}
              </div>
            )}
            <Link
              href={`/agencies/${agency.slug}`}
              className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {t("agencyPage")}
            </Link>
          </div>
        </section>

        {page.summary && <p className="max-w-196 text-lead text-ink-muted">{page.summary}</p>}

        <div className="flex flex-col gap-12">
          <StandardSections
            page={page}
            mapUrl={offer.mapUrl}
            locale={locale}
            times={tTrip.rich("pickup.times", {
              times: formatDepartureTime(offer.departsAt, locale),
              clock: (chunks) => <span dir="ltr">{chunks}</span>,
            })}
          />
        </div>
      </div>
      {request && (
        <BookOffer
          offerId={offer.id}
          version={offer.version}
          locale={locale}
          price={<span dir="auto">{formatEgp(offer.totalPiasters, locale)}</span>}
        />
      )}
    </article>
  );
}

/** AC-8: facts only, each beside what was asked for. */
async function Differences({
  offer,
  request,
  locale,
}: {
  offer: CustomOffer;
  request: MyCustomRequest;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "customTrips.offers" });
  const words = await tripWords(locale);
  const found = offerDifferences(request, offer);
  const list = (items: string[]) =>
    new Intl.ListFormat(localeTag(locale), { style: "long", type: "conjunction" }).format(items);
  const names = new Map(request.activities.map((activity) => [activity.id, activity.name]));

  const lines: ReactNode[] = [];
  if (found.date) {
    lines.push(
      t("otherDate", {
        date: formatTripDate(offer.date, locale),
        asked: formatTripDate(request.tripDate, locale),
      }),
    );
  }
  if (found.stay && request.stay) {
    lines.push(
      t("otherStay", {
        stay: words(`lists.stays.${found.stay}.label`),
        asked: words(`lists.stays.${request.stay}.label`),
      }),
    );
  }
  if (found.missing.length > 0) {
    lines.push(t("missing", { items: list(found.missing.map((id) => names.get(id) ?? id)) }));
  }
  if (found.notPossible.length > 0) {
    lines.push(t("notPossible", { items: list(found.notPossible) }));
  }

  return (
    <section
      aria-labelledby="offer-differs"
      className={`flex flex-col gap-3 rounded-card p-5 ${lines.length > 0 ? "bg-butter" : "bg-muted"}`}
    >
      {lines.length > 0 ? (
        <>
          <h3 id="offer-differs" className="text-lead font-semibold text-ink">
            {t("differs")}
          </h3>
          <ul className="flex list-disc flex-col gap-2 ps-5 text-body text-ink">
            {lines.map((line, index) => (
              <li key={index} dir="auto">
                {line}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p id="offer-differs" className="text-body text-ink">
          {t("same")}
        </p>
      )}
    </section>
  );
}
