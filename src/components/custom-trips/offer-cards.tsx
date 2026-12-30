import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { VerifiedBadge } from "@/components/agencies/verified-badge";
import { RatingLine } from "@/components/reviews/stars";
import { CalendarIcon, CheckIcon, ClockIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import {
  activitiesMatched,
  OFFER_SORTS,
  type OfferSort,
  sortOffers,
} from "@/lib/custom-trips/compare";
import { offersPath } from "@/lib/custom-trips/paths";
import type { CustomOffer, MyCustomRequest } from "@/lib/custom-trips/queries";
import { formatTripDate } from "@/lib/departures/time";
import type { Rating } from "@/lib/reviews/queries";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import { offerLength, OfferPrice } from "./offer-text";

// The offers for one request side by side (spec 0033 AC-12): facts in the same order on every card, newest
// first or by total, and nothing ever called best.

export async function OfferCards({
  request,
  ratings,
  sort,
  locale,
}: {
  request: MyCustomRequest;
  ratings: Map<string, Rating>;
  sort: OfferSort;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "customTrips.offers" });
  const { offers } = request;
  return (
    <section aria-labelledby="custom-trips-offers" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 id="custom-trips-offers" className="text-h3 font-semibold text-ink">
          {t("count", { count: offers.length, number: formatNumber(offers.length, locale) })}
        </h2>
        {offers.length > 1 && (
          <nav aria-label={t("sort")}>
            <ul className="flex flex-wrap gap-2">
              {OFFER_SORTS.map((id) => (
                <li key={id}>
                  <Link
                    href={offersPath({ sort: id })}
                    replace
                    scroll={false}
                    aria-current={id === sort ? "true" : undefined}
                    className={`inline-flex min-h-11 items-center rounded-full border px-4 text-small font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      id === sort
                        ? "border-primary bg-primary text-surface"
                        : "border-ink-muted/40 bg-surface text-ink hover:border-primary"
                    }`}
                  >
                    {t(id)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {sortOffers(offers, sort).map((offer) => (
          <li key={offer.id}>
            <OfferCard
              offer={offer}
              request={request}
              rating={ratings.get(offer.agency.id) ?? null}
              sort={sort}
              locale={locale}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

async function OfferCard({
  offer,
  request,
  rating,
  sort,
  locale,
}: {
  offer: CustomOffer;
  request: MyCustomRequest;
  rating: Rating | null;
  sort: OfferSort;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "customTrips.offers" });
  const matched = activitiesMatched(request, offer);
  const [photo] = offer.photos;
  const facts = [
    [CalendarIcon, formatTripDate(offer.date, locale)],
    [ClockIcon, await offerLength(request.nights, locale)],
    [
      CheckIcon,
      t("matched", {
        have: formatNumber(matched.have, locale),
        of: formatNumber(matched.of, locale),
      }),
    ],
  ] as const;

  return (
    <article className="group relative flex h-full flex-col gap-4 rounded-card bg-muted p-2.5 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary">
      <div className="relative aspect-[16/10] overflow-hidden rounded-card bg-sky">
        {photo && (
          <Image
            src={mediaUrl(photo.path)}
            alt=""
            fill
            sizes="(min-width: 1024px) 20rem, (min-width: 640px) 45vw, 95vw"
            className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
          />
        )}
        {offer.version > 1 && (
          <span className="absolute start-3 top-3 rounded-full bg-surface px-3 py-1 text-small font-semibold text-ink">
            {t("updated")}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-4 px-2.5 pb-2.5">
        <div className="flex flex-col gap-1">
          <h3 className="text-lead font-semibold text-ink">{offer.page.title}</h3>
          <p className="text-small text-ink-muted">
            {t.rich("by", {
              name: offer.agency.name,
              agency: (name) => (
                <span lang={offer.agency.lang} dir="auto" className="font-semibold text-ink">
                  {name}
                </span>
              ),
            })}
          </p>
          {(offer.agency.verified || rating) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {offer.agency.verified && <VerifiedBadge locale={locale} />}
              {rating && <RatingLine rating={rating} locale={locale} />}
            </div>
          )}
        </div>
        <ul className="flex flex-col gap-1.5 text-small text-ink">
          {facts.map(([Icon, text]) => (
            <li key={text} className="flex items-start gap-2">
              <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
              {text}
            </li>
          ))}
        </ul>
        <div className="mt-auto flex flex-col gap-3 border-t border-ink/10 pt-4">
          <OfferPrice offer={offer} locale={locale} />
          <Link
            href={offersPath({ sort, offer: offer.id })}
            scroll={false}
            aria-label={t("openNamed", { title: offer.page.title, agency: offer.agency.name })}
            className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 after:absolute after:inset-0 after:content-[''] group-hover:underline focus-visible:outline-none"
          >
            {t("open")}
          </Link>
        </div>
      </div>
    </article>
  );
}
