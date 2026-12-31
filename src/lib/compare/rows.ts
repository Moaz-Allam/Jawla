import { formatUnits } from "@/lib/fx/convert";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { pricedAsCheapestDate } from "@/lib/departures/prices";
import type { PublicDeparture } from "@/lib/departures/queries";
import { formatDepartureDay, formatDepartureTime } from "@/lib/departures/time";
import { agencyDisplayName } from "@/lib/discovery/home";
import { type ContentLang, destinationName, tripText } from "@/lib/discovery/localized";
import { formatRating } from "@/lib/reviews/format";
import type { Rating } from "@/lib/reviews/queries";
import { ADULT_AGE, audienceList } from "@/lib/trips/audience";
import { galleryOrder, groupItinerary, inclusionsWith } from "@/lib/trips/content";
import { CANCELLATION_RULES, costName, extraCostMessage, priceView } from "@/lib/trips/display";
import { durationMessage, formatEgp, formatNumber } from "@/lib/trips/format";
import type { ExtraCost, ItineraryStep } from "@/lib/trips/schemas";
import type { PhotoBox } from "@/lib/trips/standard/lists";
import type { StoredPage } from "@/lib/trips/standard/page";

// The comparison table's rows (spec 0008 AC-5, AC-6): one column per trip in the address order, every
// value from the database and worded as the trip page and trip card word it. Pure: the page passes a
// translator over the whole message tree. Nothing is ranked, sorted, or highlighted (rule 2).

type Inclusion = "included" | "not_included" | null;

export type CompareTrip = {
  id: string;
  slug: string;
  title: string;
  /** Spec 0018 AC-12. */
  title_ar: string | null;
  price_per_person_piasters: number | null;
  child_price_per_person_piasters: number | null;
  child_max_age: number | null;
  duration_hours: number | null;
  duration_days: number | null;
  duration_nights: number | null;
  incl_transport: Inclusion;
  incl_guide: Inclusion;
  incl_meals: Inclusion;
  incl_accommodation: Inclusion;
  incl_equipment: Inclusion;
  incl_entry_tickets: Inclusion;
  included_other: string[];
  itinerary: ItineraryStep[];
  extra_costs: ExtraCost[];
  pickup_area: string | null;
  /** Owner 2026-12-21 (migration `trip_transport_and_audience`). */
  departure_location: string | null;
  transport_to_destination: string | null;
  transport_at_destination: string | null;
  audience: string[];
  min_age: number | null;
  /** Spec 0031: the standard page's sentences, in both languages; null for older trips. */
  page: StoredPage | null;
  agency: { slug: string; name: string; name_ar: string | null };
  destination: { slug: string; name: string; name_ar: string | null };
  media: {
    id: string;
    kind: "photo" | "video";
    storage_path: string;
    position: number;
    caption: string | null;
    created_at: string;
    slot: PhotoBox | null;
  }[];
};

/** A trip's dates from `api.trip_departures`, or `failed` when that call failed. */
export type CompareDates = { failed: true } | { failed: false; rows: PublicDeparture[] };

export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** One line of a cell: `content` marks agency written English (rendered `lang="en" dir="auto"`). */
export type CompareLine = { text: string; content?: boolean };

export type CompareCell =
  | {
      type: "trip";
      title: string;
      /** Spec 0018 AC-12: the language of `title` (Arabic only on Arabic pages with an Arabic title). */
      lang: ContentLang;
      href: string;
      cover: { path: string; alt: string } | null;
    }
  | { type: "link"; text: string; href: string; content?: boolean }
  | { type: "lines"; lines: CompareLine[]; more?: { text: string; href: string } }
  | { type: "dates"; items: { iso: string; day: string; time: string }[] };

export type CompareRow = { id: string; label: string; cells: CompareCell[]; note?: string };

const text = (value: string, content = false): CompareCell => ({
  type: "lines",
  lines: [{ text: value, content }],
});

function inclusionText(value: Inclusion, t: Translate): CompareCell {
  if (value === "included") return text(t("compare.included"));
  if (value === "not_included") return text(t("compare.notIncluded"));
  return text(t("compare.notStated"));
}

/**
 * The AC-5 rows for these trips (in order) and their dates (same order). `estimates` holds each adult
 * price's display currency estimate (spec 0005 AC-21, spec 0008 follow-up for 06b), or null.
 */
export function buildCompareRows(
  trips: readonly CompareTrip[],
  dates: readonly CompareDates[],
  locale: AppLocale,
  t: Translate,
  estimates: readonly (string | null)[] = [],
  /** Spec 0022 AC-8: published ratings by trip id; null while reviews are off (no row). */
  ratings: ReadonlyMap<string, Rating> | null = null,
): CompareRow[] {
  const tripHref = (trip: CompareTrip) => `/trips/${trip.slug}`;
  const hours = platform.freeCancellationHoursBeforeDeparture;
  const notStated = () => text(t("compare.notStated"));

  // Spec 0019 AC-6 (owner 2026-12-10): the next dates with a free seat, never a seat count, and no
  // "Current availability" row; a trip with every date full reads "Sold out".
  const dateCells = trips.map((_trip, index): CompareCell => {
    const result = dates[index];
    if (!result || result.failed) return text(t("compare.datesUnavailable"));
    if (result.rows.length === 0) return text(t("discovery.card.noDates"));
    const open = result.rows
      .filter((row) => row.available > 0)
      .slice(0, platform.compareDatesShown);
    if (open.length === 0) return text(t("discovery.card.soldOut"));
    return {
      type: "dates",
      items: open.map((row) => ({
        iso: row.departsAt,
        day: formatDepartureDay(row.departsAt, locale),
        time: formatDepartureTime(row.departsAt, locale),
      })),
    };
  });

  // Spec 0022 AC-8: the published average and count, written the same way for every trip, never
  // highlighted or used to order the columns (rule 2).
  const ratingRow: CompareRow[] = ratings
    ? [
        {
          id: "rating",
          label: t("compare.rows.rating"),
          cells: trips.map((trip) => {
            const rating = ratings.get(trip.id);
            if (!rating) return text(t("reviews.noneShort"));
            return text(
              t("reviews.summary", {
                average: formatRating(rating.average, locale),
                count: rating.count,
                number: formatNumber(rating.count, locale),
              }),
            );
          }),
        },
      ]
    : [];

  return [
    {
      id: "trip",
      label: t("compare.rows.trip"),
      cells: trips.map((trip) => {
        const cover = galleryOrder(trip.media).find((item) => item.kind === "photo");
        const title = tripText(trip, locale).title;
        return {
          type: "trip",
          title: title.text,
          lang: title.lang,
          href: tripHref(trip),
          cover: cover
            ? {
                path: cover.storage_path,
                alt:
                  (cover.slot && trip.page?.[locale].photos[cover.slot]) ??
                  cover.caption ??
                  t("trip.gallery.photoAlt", { title: title.text, number: 1 }),
              }
            : null,
        };
      }),
    },
    {
      id: "agency",
      label: t("compare.rows.agency"),
      cells: trips.map((trip) => ({
        type: "link",
        text: agencyDisplayName({ name: trip.agency.name, nameAr: trip.agency.name_ar }, locale),
        href: `/agencies/${trip.agency.slug}`,
        content: !(locale === "ar" && trip.agency.name_ar),
      })),
    },
    {
      id: "destination",
      label: t("compare.rows.destination"),
      cells: trips.map((trip) => {
        const name = destinationName(trip.destination, locale);
        return text(name.text, name.lang === "en");
      }),
    },
    ...ratingRow,
    {
      id: "price",
      label: t("compare.rows.price"),
      cells: trips.map((trip, index) => {
        // Spec 0024 AC-8: the card's price, the lowest open date's ("From" when dates differ).
        const result = dates[index];
        const priced = pricedAsCheapestDate(trip, result && !result.failed ? result.rows : []);
        const view = priceView(priced.trip, locale);
        if (!view.price) return text(t("trip.price.missing"));
        const shown = priced.from ? `${t("trip.price.from")} ${view.price}` : view.price;
        const lines: CompareLine[] = [{ text: `${shown} ${t(`trip.${view.perUnitKey}`)}` }];
        const estimate = estimates[index];
        if (estimate) lines.push({ text: estimate });
        if (view.child) lines.push({ text: t("trip.price.childLine", view.child) });
        return { type: "lines", lines };
      }),
    },
    {
      id: "fees",
      label: t("compare.rows.fees"),
      cells: trips.map((trip) => {
        const mandatory = trip.extra_costs.filter((cost) => cost.mandatory);
        // Spec 0035: activities every traveler has are paid with the booking, so they count too.
        const required = (trip.page?.[locale]?.addOns ?? []).filter((addOn) => addOn.required);
        if (mandatory.length === 0 && required.length === 0) return text(t("compare.none"));
        // Spec 0039: each price in the currency the agency wrote it in.
        const money = (amount: number, currency: string | undefined) =>
          currency === "USD" || currency === "EUR"
            ? formatUnits(amount, currency, locale)
            : formatEgp(amount * 100, locale);
        const requiredLines = required.flatMap((addOn) => [
          { text: addOn.text, content: true },
          {
            text:
              addOn.foreignEgp === addOn.egp && addOn.foreignCurrency === addOn.currency
                ? t("compare.requiredOne", { price: money(addOn.egp, addOn.currency) })
                : t("compare.requiredTwo", {
                    price: money(addOn.egp, addOn.currency),
                    foreign: money(addOn.foreignEgp, addOn.foreignCurrency),
                  }),
          },
        ]);
        return {
          type: "lines",
          lines: [
            ...requiredLines,
            ...mandatory.flatMap((cost) => {
              const message = extraCostMessage(cost, locale);
              const amount =
                message.key === "extraCosts.varies"
                  ? t(`trip.${message.key}`)
                  : t(`trip.${message.key}`, message.values);
              const name = costName(cost, locale);
              return [{ text: name.children, content: name.lang === "en" }, { text: amount }];
            }),
          ],
        };
      }),
    },
    {
      id: "duration",
      label: t("compare.rows.duration"),
      cells: trips.map((trip) => {
        const duration = durationMessage(trip, locale);
        if (!duration) return notStated();
        return text(
          duration.key === "hours"
            ? t("trip.duration.hours", duration.values)
            : t("trip.duration.daysNights", duration.values),
        );
      }),
    },
    {
      id: "departure",
      label: t("compare.rows.departure"),
      cells: trips.map((trip) =>
        trip.page?.[locale].from
          ? text(trip.page[locale].from!)
          : trip.departure_location
            ? text(trip.departure_location, true)
            : notStated(),
      ),
    },
    {
      id: "transport",
      label: t("compare.rows.transport"),
      // Owner 2026-12-21: the inclusion, then the agency's own words on getting there and around,
      // each under the trip page's label.
      cells: trips.map((trip) => {
        const written = trip.page?.[locale].transport;
        if (written) return text(written);
        const inclusion = inclusionText(trip.incl_transport, t);
        const extra: CompareLine[] = [];
        if (trip.transport_to_destination) {
          extra.push(
            {
              text: trip.departure_location
                ? t("trip.pickup.transportFrom", { place: trip.departure_location })
                : t("trip.pickup.transportTo"),
            },
            { text: trip.transport_to_destination, content: true },
          );
        }
        if (trip.transport_at_destination) {
          extra.push(
            {
              text: t("trip.pickup.transportAt", {
                place: destinationName(trip.destination, locale).text,
              }),
            },
            { text: trip.transport_at_destination, content: true },
          );
        }
        if (extra.length === 0 || inclusion.type !== "lines") return inclusion;
        return { type: "lines", lines: [...inclusion.lines, ...extra] };
      }),
    },
    {
      id: "meals",
      label: t("compare.rows.meals"),
      // Spec 0031: which meals, in words; pages written before that say only "Included".
      cells: trips.map((trip) => {
        const written = trip.page?.[locale].meals;
        return written ? text(written) : inclusionText(trip.incl_meals, t);
      }),
    },
    {
      id: "accommodation",
      label: t("compare.rows.accommodation"),
      // Spec 0031: a day trip has no bed to state, so it says none rather than "Not stated".
      cells: trips.map((trip) =>
        trip.page && trip.incl_accommodation === null
          ? text(t("compare.none"))
          : inclusionText(trip.incl_accommodation, t),
      ),
    },
    {
      id: "activities",
      label: t("compare.rows.activities"),
      cells: trips.map((trip) => {
        const page = trip.page?.[locale];
        if (page) {
          return {
            type: "lines",
            // The stops only: a plan always opens with leaving and closes with coming back.
            lines: page.plan
              .slice(1, -1)
              .slice(0, platform.compareActivitiesShown)
              .map((step) => ({ text: step.title })),
          };
        }
        const groups = groupItinerary(trip.itinerary);
        const titles = [...groups.undated, ...groups.days.flatMap((day) => day.steps)]
          // Spec 0025 AC-3: an optional activity says so.
          .map((step) =>
            step.optional ? `${step.title} (${t("trip.itinerary.optionalShort")})` : step.title,
          )
          .slice(0, platform.compareActivitiesShown);
        if (titles.length === 0) return notStated();
        return { type: "lines", lines: titles.map((title) => ({ text: title, content: true })) };
      }),
    },
    {
      id: "pickup",
      label: t("compare.rows.pickup"),
      cells: trips.map((trip) => {
        const meeting = trip.page?.[locale].meeting;
        if (meeting) return text(meeting);
        return trip.pickup_area ? text(trip.pickup_area, true) : notStated();
      }),
    },
    // Spec 0031: only when one of the trips states it, so older trips add no empty row.
    ...(trips.some((trip) => trip.page?.[locale].people)
      ? [
          {
            id: "group",
            label: t("compare.rows.group"),
            cells: trips.map((trip) => {
              const people = trip.page?.[locale].people;
              return people ? text(people) : notStated();
            }),
          },
        ]
      : []),
    {
      id: "audience",
      label: t("compare.rows.audience"),
      // Owner 2026-12-21: who the agency says the trip suits and its minimum age, as on the trip page.
      cells: trips.map((trip) => {
        const lines: CompareLine[] = audienceList(trip.audience).map((value) => ({
          text: t(`trip.audience.${value}`),
        }));
        if (trip.min_age !== null) {
          lines.push({
            text:
              trip.min_age >= ADULT_AGE
                ? t("trip.audience.adultsOnly", { age: trip.min_age })
                : t("trip.audience.minAge", { age: trip.min_age }),
          });
        }
        return lines.length === 0 ? notStated() : { type: "lines", lines };
      }),
    },
    {
      id: "inclusions",
      label: t("compare.rows.inclusions"),
      cells: trips.map((trip) => {
        const page = trip.page?.[locale];
        const all: CompareLine[] = page
          ? page.included.map((line) => ({ text: line }))
          : [
              ...inclusionsWith(trip, "included").map((key) => ({
                text: t(`trip.inclusion.${key}`),
              })),
              ...trip.included_other.map((item) => ({ text: item, content: true })),
            ];
        if (all.length === 0) return notStated();
        const shown = all.slice(0, platform.compareInclusionsShown);
        const hidden = all.length - shown.length;
        return {
          type: "lines",
          lines: shown,
          more:
            hidden > 0
              ? {
                  text: t("compare.more", {
                    count: hidden,
                    countText: formatNumber(hidden, locale),
                  }),
                  href: tripHref(trip),
                }
              : undefined,
        };
      }),
    },
    {
      id: "cancellation",
      label: t("compare.rows.cancellation"),
      cells: trips.map(() => ({
        type: "lines",
        lines: CANCELLATION_RULES.filter((rule) => rule !== "agency").map((rule) => ({
          text: t(`trip.cancellation.${rule}`, { hours }),
        })),
      })),
    },
    {
      id: "dates",
      label: t("compare.rows.dates"),
      cells: dateCells,
      note: t("trip.dates.egyptTime"),
    },
  ];
}
