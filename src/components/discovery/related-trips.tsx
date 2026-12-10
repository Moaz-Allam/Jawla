import { getTranslations } from "next-intl/server";
import { DisplayHeading, Eyebrow } from "@/components/public/display-heading";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { newestFirst } from "@/lib/discovery/listing";
import { destinationName } from "@/lib/discovery/localized";
import { loadCardDepartures, loadVisibleTrips } from "@/lib/discovery/queries";
import { TripGrid } from "./trip-grid";

// Spec 0013: the reference's "You might also love" row under a tour, filled with other visible trips
// in the same destination (newest first). Left out when there are none. Owner (2026-12-10, second
// round): the trip page's own width and side padding, not the narrower content page width.

const RELATED_MAX = 3;

export async function RelatedTrips({
  locale,
  tripId,
  destination,
}: {
  locale: AppLocale;
  tripId: string;
  destination: { id: string; name: string; name_ar: string | null };
}) {
  const related = (await loadVisibleTrips())
    .filter((trip) => trip.destination.id === destination.id && trip.id !== tripId)
    .sort(newestFirst)
    .slice(0, RELATED_MAX);
  if (related.length === 0) return null;
  const next = await loadCardDepartures(related.map((trip) => trip.id));
  const t = await getTranslations({ locale, namespace: "trip.related" });

  return (
    <section
      aria-labelledby="related-trips"
      className="mx-auto w-full max-w-[91.25rem] px-5 py-16 md:px-7.5 lg:py-25"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col items-start gap-4">
          <Eyebrow>{t("eyebrow")}</Eyebrow>
          <DisplayHeading
            id="related-trips"
            parts={{
              before: t("title.before"),
              accent: t("title.accent", {
                destination: destinationName(destination, locale).text,
              }),
            }}
          />
        </div>
        <Link
          href="/trips"
          className={buttonClasses("primary", "self-start lg:self-auto", { arrow: true })}
        >
          {t("seeAll")}
          <ButtonArrow />
        </Link>
      </div>
      <div className="mt-10">
        {/* Below the fold: no eager card or preload competes with the trip cover (spec 0018 AC-18). */}
        <TripGrid trips={related} nextByTrip={next} locale={locale} layout="row" eagerCount={0} />
      </div>
    </section>
  );
}
