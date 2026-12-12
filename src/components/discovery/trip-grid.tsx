import type { AppLocale } from "@/i18n/routing";
import type { NextDeparture } from "@/lib/discovery/cards";
import type { ListingTrip } from "@/lib/discovery/listing";
import { logger } from "@/lib/observability/logger";
import { type Rating, tripRatings } from "@/lib/reviews/queries";
import { TripCard } from "./trip-card";

// Trip cards in a list (spec 0005 AC-2). `grid`: 1 column below 640px, 2 from 640, 3 from 1024; the
// first `eagerCount` covers load eagerly and only the first is preloaded. `row`: a swipeable row on
// phones and tablets (the home featured row), the same 3 column grid on desktop, all lazy.
// Spec 0022 AC-8: one read of the cards' ratings (none while reviews are off; a failed read shows
// the cards without them).

const GRID_SIZES =
  "(min-width: 1200px) 384px, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw";
const ROW_SIZES =
  "(min-width: 1200px) 384px, (min-width: 1024px) 33vw, (min-width: 640px) 45vw, 80vw";

async function ratingsOf(trips: readonly ListingTrip[]): Promise<ReadonlyMap<string, Rating>> {
  try {
    return await tripRatings(trips.map((trip) => trip.id));
  } catch (error) {
    logger.warn("discovery.ratings_read_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return new Map();
  }
}

export async function TripGrid({
  trips,
  nextByTrip,
  locale,
  layout = "grid",
  eagerCount = 3,
  headingLevel = "h3",
}: {
  trips: readonly ListingTrip[];
  /** Null when the dates call failed: the cards then show no date line. */
  nextByTrip: ReadonlyMap<string, NextDeparture> | null;
  locale: AppLocale;
  layout?: "grid" | "row";
  eagerCount?: number;
  headingLevel?: "h2" | "h3";
}) {
  const ratings = await ratingsOf(trips);
  if (layout === "row") {
    return (
      <ul className="-mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-7.5 lg:overflow-visible lg:px-0 lg:pb-0">
        {trips.map((trip) => (
          <li key={trip.id} className="flex w-[80%] shrink-0 snap-start sm:w-[45%] lg:w-auto">
            <TripCard
              trip={trip}
              next={nextByTrip?.get(trip.id)}
              rating={ratings.get(trip.id)}
              datesUnavailable={nextByTrip === null}
              locale={locale}
              sizes={ROW_SIZES}
              loading="lazy"
              headingLevel={headingLevel}
              className="w-full"
            />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul className="grid gap-5 sm:grid-cols-2 sm:gap-7.5 lg:grid-cols-3">
      {trips.map((trip, index) => (
        <li key={trip.id} className="flex">
          <TripCard
            trip={trip}
            next={nextByTrip?.get(trip.id)}
            rating={ratings.get(trip.id)}
            datesUnavailable={nextByTrip === null}
            locale={locale}
            sizes={GRID_SIZES}
            loading={index < eagerCount ? "eager" : "lazy"}
            preload={index === 0 && eagerCount > 0}
            headingLevel={headingLevel}
            className="w-full"
          />
        </li>
      ))}
    </ul>
  );
}
