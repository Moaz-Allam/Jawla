import { slugify } from "@/lib/admin/schemas";
import { type Answers, placeKey, type Stop } from "./answers";
import type { StandardPage, Words } from "./compose";
import { DAY_PLAN, type TripOptions } from "./lists";
import {
  destinationsOf,
  gearNeeded,
  gearPrice,
  citiesOf,
  meetingPointsOf,
  ownMeetingIn,
  meets,
  ownActivities,
} from "./questions";
import { hasVehicle, plannedStops, tripHours } from "./times";

// The trip's older columns, filled from the form (spec 0031): cards, search, comparison, checkout,
// emails, and structured data keep reading them. `api.apply_trip_form` accepts only these keys.

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
const piasters = (egp: number) => egp * 100;

type Included = "included" | "not_included" | null;

export function deriveFields(
  answers: Answers,
  options: TripOptions,
  pages: { en: StandardPage; ar: StandardPage },
  words: { en: Words; ar: Words },
) {
  const a = answers;
  const { en, ar } = pages;
  const overnight = a.length === "overnight";
  const stops = plannedStops(a).map((item) => item.stop);
  const activity = (code: string) => options.activities.find((item) => item.code === code);
  // Spec 0035: the page keeps one map link, so it has one only when there is one meeting point; a
  // link to one city's point would send the other city's travelers to the wrong place.
  const points = meetingPointsOf(a);
  // Spec 0040: or the one the agency named itself, with its own map link.
  const cities = citiesOf(a);
  const own = cities.length === 1 && !options.offer ? ownMeetingIn(a, cities[0]!) : undefined;
  const point = own
    ? { mapUrl: own.map ?? null }
    : points.length === 1
      ? options.meetingPoints.find((item) => item.code === points[0])
      : undefined;
  const gear = gearNeeded(a, options);
  const childPays = a.children === "less" && a.childPrice !== undefined;

  const tickets = stops.map((stop) => stop.ticket);
  const entry: Included = tickets.includes("extra")
    ? tickets.includes("included")
      ? null
      : "not_included"
    : tickets.includes("included")
      ? "included"
      : null;
  const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  /** One cost, named in both languages: `of` gives the values of `key` in one of them. */
  const cost = (
    key: string,
    of: (locale: "en" | "ar", t: Words) => Record<string, string>,
    egp: number | undefined,
    mandatory: boolean,
  ) => ({
    label: clip(upper(words.en(key, of("en", words.en))), 100),
    label_ar: clip(words.ar(key, of("ar", words.ar)), 100),
    ...(egp === undefined ? {} : { amount_piasters: piasters(egp) }),
    // A ticket the plan needs is a cost nobody can skip, so every price shows it up front (rule 2).
    mandatory: mandatory && egp !== undefined,
    per: "person" as const,
  });
  /** The place, and its day when the trip goes there on more than one. */
  const placeName = (stop: Stop, locale: "en" | "ar", t: Words) => {
    const row = options.places.find((item) => item.code === stop.place);
    // Spec 0040: a day of the plan is in the trip's destination.
    const destination = options.destinations.find((item) => item.slug === a.destination);
    const day =
      stop.place === DAY_PLAN && destination
        ? ((locale === "ar" ? destination.nameAr : null) ?? destination.name)
        : undefined;
    const label =
      day ?? (locale === "ar" ? row?.labelAr : row?.label) ?? stop.placeName ?? stop.place;
    return stops.some((other) => other !== stop && placeKey(other) === placeKey(stop))
      ? t("text.onDay", { place: label, day: String(stop.day ?? 1) })
      : label;
  };

  const describe = (page: StandardPage) =>
    clip(
      [
        page.summary ?? "",
        // Spec 0040: an activity with no description is its name alone.
        ...page.plan.map((step) => (step.text ? `${step.title}: ${step.text}` : step.title)),
        [page.people ? `${page.people}.` : "", page.running ?? ""].filter(Boolean).join(" "),
      ]
        .filter(Boolean)
        .join("\n\n"),
      5000,
    );

  return {
    slug: slugify(en.title).slice(0, 56).replace(/-+$/, ""),
    destination_slug: destinationsOf(a, options)[0] ?? null,
    title: en.title,
    title_ar: ar.title,
    summary: en.summary,
    summary_ar: ar.summary,
    description: describe(en),
    description_ar: describe(ar),
    price_per_person_piasters: a.price === undefined ? null : piasters(a.price),
    child_price_per_person_piasters: childPays ? piasters(a.childPrice!) : null,
    child_max_age: childPays ? (a.childMaxAge ?? null) : null,
    duration_hours: tripHours(a),
    duration_days: overnight ? (a.nights ?? 0) + 1 : null,
    duration_nights: overnight ? (a.nights ?? null) : null,
    incl_transport: (hasVehicle(a) ? "included" : "not_included") as Included,
    incl_guide: ((a.languages ?? []).length > 0 ? "included" : null) as Included,
    // A snack is not a meal: the page lists it, the search and the comparison do not count it.
    incl_meals: (a.meals?.some((meal) => meal.cost === "included" && meal.id !== "snack")
      ? "included"
      : "not_included") as Included,
    incl_accommodation: (overnight ? "included" : null) as Included,
    incl_equipment: (gear.length === 0
      ? null
      : a.gear === "included"
        ? "included"
        : "not_included") as Included,
    incl_entry_tickets: entry,
    itinerary: compact(en.plan).map((step) => ({
      title: clip(step.title, 100),
      ...(step.text ? { details: clip(step.text, 500) } : {}),
      ...(step.time ? { time: step.time } : {}),
      ...(step.day === null ? {} : { day: step.day }),
    })),
    extra_costs: [
      ...stops
        .filter((stop) => stop.ticket === "extra")
        .map((stop) =>
          cost(
            "text.ticketFor",
            (locale, t) => ({ place: placeName(stop, locale, t) }),
            stop.ticketEgp,
            true,
          ),
        ),
      ...(a.gear === "extra"
        ? gear.map((item) =>
            cost(
              "text.gearOut",
              (locale) => ({ gear: (locale === "ar" ? item.gearAr : item.gear) ?? "" }),
              gearPrice(a, item.code),
              false,
            ),
          )
        : []),
      // Spec 0034: a public trip's priced activities are bought online with the booking, so they are
      // not costs paid on site; an offer's, and an extra with no price, still are.
      ...stops.flatMap((stop) =>
        stop.doing
          .filter(
            (item) => item.cost === "extra" && (Boolean(options.offer) || item.egp === undefined),
          )
          .map((item) =>
            cost(
              "text.doing",
              (locale, t) => ({
                noun:
                  (locale === "ar" ? activity(item.id)?.nounAr : activity(item.id)?.noun) ??
                  item.id,
                place: placeName(stop, locale, t),
              }),
              item.egp,
              false,
            ),
          ),
      ),
      // The traveler's own words are the label in both languages (spec 0033).
      ...ownActivities(a, options)
        .filter((item) => item.cost === "extra")
        .map((item) => ({
          label: clip(item.text, 100),
          label_ar: clip(item.text, 100),
          ...(item.egp === undefined ? {} : { amount_piasters: piasters(item.egp) }),
          mandatory: false,
          per: "person" as const,
        })),
    ],
    // Spec 0035: two cities' meeting points can be longer than the column; the page has them in full.
    pickup_area: en.meeting === null ? null : clip(en.meeting, 120),
    departure_location: en.from,
    transport_to_destination: en.transport,
    meeting_point_map_url: meets(a) ? (point?.mapUrl ?? null) : null,
    audience: [...(a.audience ?? [])],
    min_age: a.minAge ? a.minAge : null,
  };
}

export type DerivedFields = ReturnType<typeof deriveFields>;

/**
 * Spec 0040: a plan of days has a step for each activity, and the column holds 30. A longer plan keeps
 * its first and last steps, and each day's activities in between as one step.
 */
function compact(plan: StandardPage["plan"]): StandardPage["plan"] {
  if (plan.length <= 30) return plan;
  const first = plan[0]!;
  const last = plan.at(-1)!;
  const days = new Map<number, StandardPage["plan"]>();
  for (const step of plan.slice(1, -1)) {
    const day = step.day ?? 1;
    days.set(day, [...(days.get(day) ?? []), step]);
  }
  return [
    first,
    ...[...days.entries()].map(([, steps]) => ({
      ...steps[0]!,
      title: steps.map((step) => step.title).join(", "),
      text: steps
        .map((step) => step.text)
        .filter(Boolean)
        .join(" "),
    })),
    last,
  ].slice(0, 30);
}
