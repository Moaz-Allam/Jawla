import type { AppLocale } from "@/i18n/routing";
import { formatUnits } from "@/lib/fx/convert";
import { formatEgp, formatNumber, localeTag } from "../format";
import { type Answers, type Doing, placeKey, type Stop, typedKey } from "./answers";
import {
  boxDay,
  DAY_PLAN,
  ON_THE_ROAD,
  OTHER,
  PHOTO_BOXES,
  type PhotoBox,
  type PriceCurrency,
  type TripOptions,
} from "./lists";
import {
  citiesOf,
  destinationsOf,
  isDayPlan,
  gearNeeded,
  gearPrice,
  meetingPointsOf,
  meets,
  ownActivities,
  ownMeetingIn,
  picksUp,
} from "./questions";
import { endsNextDay, hasVehicle, timedStops, toClock, tripHours } from "./times";
import { ENTRY_TICKET, ENTRY_TICKET_GATE } from "./upgrade";

// The writer of the standard trip page (spec 0031): answers in, every sentence of the page out, in one
// language. An unanswered question leaves its line out, so the same function draws the form's preview.
// The server stores the result on the trip in English and Arabic. The only agency text in it is what the
// agency typed itself (spec 0034 and 0035: an activity, its description, a place, a stay), on both pages as typed.

/** `t` over `messages/trip-form.<locale>.json`. */
export type Words = (key: string, values?: Record<string, string | number>) => string;

export type PlanStep = {
  /** Overnight trips: the day, from 1. */
  day: number | null;
  /** HH:MM, on the first day only: later days have no clock. */
  time: string | null;
  /** How long the stop is. */
  duration: string | null;
  /** Spec 0040: the last step of a day of the plan, under which the page shows that day's photos. */
  photosOfDay?: number;
  title: string;
  text: string;
  ticket: string | null;
  extras: PaidLine[];
};
/**
 * A cost line. Spec 0034: `foreign` is the price for non-Egyptians when it differs (then `price` is
 * the Egyptians' one), and `addOn` marks an activity travelers add when they book and pay online.
 * Pages written before spec 0034 have neither.
 */
export type PaidLine = {
  text: string;
  price: string | null;
  foreign?: string | null;
  addOn?: boolean;
  /** Spec 0035: an activity every traveler has and pays for when booking, not one they choose. */
  required?: boolean;
  /** Spec 0039: the add-on it is (`AddOn.key`), so the page can show a dollar price in pounds. */
  key?: string;
};

/**
 * Spec 0034: an activity travelers can add when they book, priced per person in whole EGP. `key` names
 * it on the booking (`private.trip_add_ons` builds the same keys from the live answers).
 */
export type AddOn = {
  key: string;
  text: string;
  egp: number;
  foreignEgp: number;
  /** Spec 0035: every booking has it, for each traveler. */
  required?: boolean;
  /** Spec 0039: the currency of `egp` and of `foreignEgp`, when not EGP. */
  currency?: Exclude<PriceCurrency, "EGP">;
  foreignCurrency?: Exclude<PriceCurrency, "EGP">;
};

export type StandardPage = {
  title: string;
  summary: string | null;
  /** The city the trip leaves from (spec 0035: or the cities, "Cairo or Aswan"). */
  from: string | null;
  /** "Small group trip: up to 14 travelers" */
  people: string | null;
  running: string | null;
  languages: string | null;
  ages: string | null;
  effort: string | null;
  highlights: string[];
  plan: PlanStep[];
  included: string[];
  notIncluded: PaidLine[];
  /** The meals of the price in a few words, for the comparison; null when it has none. */
  meals: string | null;
  bring: string[];
  notAllowed: string[];
  goodFor: string[];
  notSuitable: string[];
  know: string[];
  meeting: string | null;
  /**
   * Spec 0035: on a trip that leaves from several cities, where each city's travelers meet (its point,
   * or their hotel), with its map link: a booking's email and page show its own city's.
   */
  meetingIn?: { city: string; text: string; mapUrl: string | null }[];
  returns: string | null;
  transport: string | null;
  photos: Record<PhotoBox, string>;
  /** Spec 0034: what travelers can add when they book. Missing on pages written before it. */
  addOns?: AddOn[];
};

/** A day trip up to this many travelers is a small group (GetYourGuide's rule; 18 overnight). */
const SMALL_GROUP = { day: 15, overnight: 18 } as const;
const FULL_DAY_HOURS = 8;
const PHOTO_STOP = "photo_stop";

export function compose(
  answers: Answers,
  options: TripOptions,
  locale: AppLocale,
  t: Words,
): StandardPage {
  const a = answers;
  const ar = locale === "ar";
  const list = new Intl.ListFormat(localeTag(locale), { style: "long", type: "conjunction" });
  const join = (words: string[]) => list.format(words);
  const orList = new Intl.ListFormat(localeTag(locale), { style: "long", type: "disjunction" });
  const either = (words: string[]) => orList.format(words);
  const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const egp = (value: number) => formatEgp(value * 100, locale);
  /** Spec 0039: a price in its own currency, as the agency wrote it. */
  const money = (value: number, currency: PriceCurrency | undefined) =>
    currency === undefined || currency === "EGP"
      ? egp(value)
      : formatUnits(value, currency, locale);
  const counted = (key: string, count: number) =>
    t(`text.${key}`, { count, n: formatNumber(count, locale) });
  const length = (minutes: number, alone = false) => minutesText(t, locale, minutes, alone);

  // Spec 0035: a place the agency named itself reads as typed, wherever the page names it.
  const typedPlace = (stop: Stop | undefined) =>
    stop?.placeName
      ? { code: OTHER, label: stop.placeName, line: stop.placeName, see: stop.placeName }
      : null;
  const placeOf = (code: string | undefined) => {
    // Spec 0040: a day of a public trip's plan is in the trip's destination.
    if (code === DAY_PLAN && !options.offer) {
      const name = a.destination ? nameOf(a.destination)[0] : undefined;
      return name ? { label: name, line: name, see: name } : null;
    }
    if (code === OTHER && !options.offer) {
      return typedPlace((a.stops ?? []).find((stop) => stop.place === OTHER));
    }
    const found = options.places.find((item) => item.code === code);
    return found
      ? {
          label: ar ? found.labelAr : found.label,
          line: ar ? found.lineAr : found.line,
          see: ar ? found.seeAr : found.see,
        }
      : null;
  };
  const activityOf = (code: string) => {
    const found = options.activities.find((item) => item.code === code);
    return found
      ? {
          code,
          verb: found.verb,
          noun: ar ? found.nounAr : found.noun,
          headline: (ar ? found.headlineAr : found.headline) ?? null,
          gear: (ar ? found.gearAr : found.gear) ?? null,
        }
      : null;
  };

  const overnight = a.length === "overnight";
  const nights = overnight ? (a.nights ?? null) : null;
  const cityCodes = citiesOf(a);
  const city =
    cityCodes.length > 0 ? either(cityCodes.map((code) => t(`lists.cities.${code}`))) : null;
  const nameOf = (slug: string) => {
    const row = options.destinations.find((item) => item.slug === slug);
    return row ? [ar ? (row.nameAr ?? row.name) : row.name] : [];
  };
  // Spec 0035: a trip from several cities is "local" to none of them, so each city's travelers read
  // where it goes.
  const isHome = (slug: string) =>
    cityCodes.length === 1 && cityCodes[0]!.replaceAll("_", "-") === slug;
  const slugs = destinationsOf(a, options);
  const names = slugs.flatMap(nameOf);
  const destination = names.length > 0 ? join(names) : null;
  // "From Dahab: ..." on a Dahab trip never says "to Dahab" again.
  const local = slugs.length === 1 && isHome(slugs[0]!);
  const listedRows = meetingPointsOf(a).flatMap(
    (code) => options.meetingPoints.find((item) => item.code === code) ?? [],
  );
  // Spec 0040: a meeting point the agency named itself, with its map link if it gave one, in its city.
  const pointRows = options.offer
    ? listedRows
    : cityCodes.flatMap((code) => {
        const own = ownMeetingIn(a, code);
        if (own) return [{ label: own.name, labelAr: own.name, city: code, mapUrl: own.map ?? "" }];
        return listedRows.filter((row) => row.city === code);
      });
  // Spec 0035: with several cities, each has its meeting point ("the Nile Ritz in Cairo, or ...").
  const pointLabel = (row: (typeof pointRows)[number]) => {
    const name = ar ? row.labelAr : row.label;
    return cityCodes.length > 1
      ? t("text.pointIn", { point: name, city: t(`lists.cities.${row.city}`) })
      : name;
  };
  const point = meets(a) && pointRows.length > 0 ? either(pointRows.map(pointLabel)) : null;
  const both = a.join === "both";
  const hotel = picksUp(a);
  // Spec 0034: a public trip's priced activities are added and paid when booking; an offer's on the day.
  const online = !options.offer;
  const drives = hasVehicle(a);
  const vehicle = drives
    ? t(`lists.vehicles.${a.vehicle}.${a.ac === "yes" ? "cooled" : "text"}`)
    : null;

  // The stops in the order they happen, with their clock.
  // Spec 0034: only an offer still has the way between stops, so only an offer's stops have a clock.
  const stops = timedStops(a, Boolean(options.offer)).flatMap((item) => {
    const place =
      item.stop.place === OTHER && !options.offer
        ? typedPlace(item.stop)
        : placeOf(item.stop.place);
    return place ? [{ ...item, place }] : [];
  });
  // The drive goes to the first stop: on an offer with several places, that one is named.
  const firstSlug = options.offer
    ? options.places.find((item) => item.code === stops[0]?.stop.place)?.destination
    : a.destination;
  const driveTo = firstSlug ? (nameOf(firstSlug)[0] ?? null) : null;
  const own = ownActivities(a, options);
  // Spec 0035: an entry ticket carried over from an older draft is named in each page's language.
  const ticketWords: Record<string, string> = {
    [typedKey(ENTRY_TICKET)]: t("text.entryTicket"),
    [typedKey(ENTRY_TICKET_GATE)]: t("text.entryTicketGate"),
  };
  /** The agency's own activities at a stop (spec 0034): a public trip's only. */
  const typedOf = (stop: Stop) =>
    options.offer
      ? []
      : (stop.typed ?? []).map((item) => {
          // Spec 0040: an activity picked from Leal's list is named in each page's language.
          const listed = item.id
            ? options.activities.find((activity) => activity.code === item.id)
            : undefined;
          if (listed) return { ...item, text: ar ? listed.labelAr : listed.label };
          const named = ticketWords[typedKey(item.text)];
          return named ? { ...item, text: named } : item;
        });
  // Spec 0040 (owner 2027-01-02): a public trip's plan is days of activities, with no places.
  const dayPlan = !options.offer && (a.stops ?? []).length > 0 && (a.stops ?? []).every(isDayPlan);
  /** A day's activities in the plan's order: listed ones from older drafts, then the agency's own. */
  const activitiesOf = (stop: Stop) => [
    ...stop.doing.flatMap((item) => {
      const found = options.activities.find((activity) => activity.code === item.id);
      return found ? [{ ...item, text: ar ? found.labelAr : found.label, about: undefined }] : [];
    }),
    ...typedOf(stop),
  ];
  const dayOf = new Map(stops.map((item) => [item.stop, item.day]));
  const doing = stops.flatMap(({ stop, place }) =>
    stop.doing.flatMap((item) => {
      const activity = activityOf(item.id);
      return activity ? [{ item, stop, place, activity }] : [];
    }),
  );
  const inPrice = doing.filter(({ item }) => item.cost === "included");
  const extra = doing.filter(({ item }) => item.cost === "extra");
  // A place on two days: a line about one of them says which, so two lines never contradict and a
  // ticket paid twice is there twice.
  const onDay = (stop: Stop, label: string, name: boolean) =>
    name
      ? t("text.onDay", { place: label, day: formatNumber(dayOf.get(stop) ?? 1, locale) })
      : label;
  const others = (stop: Stop) =>
    stops
      .map((item) => item.stop)
      .filter((item) => item !== stop && placeKey(item) === placeKey(stop));
  const againOf = (stop: Stop, id: string): Doing[] =>
    others(stop).flatMap((item) => item.doing.filter((other) => other.id === id));
  const meals = (a.meals ?? []).filter((meal) => meal.cost === "included");
  const mealWord = (id: string) => t(`lists.meals.${id}.word`);

  // ---------------------------------------------------------------- title and summary
  // Spec 0035: an offer still says which place it is mainly about; a public trip's plan order leads.
  const mainFirst = (stop: Stop) => Number(Boolean(options.offer) && (stop.main ?? false));
  const leads = [...stops]
    .sort((x, y) => mainFirst(y.stop) - mainFirst(x.stop))
    .filter(
      (item, index, all) =>
        all.findIndex((other) => placeKey(other.stop) === placeKey(item.stop)) === index,
    )
    .slice(0, 2);
  // The big moment of the main place, else of the next place on the plan.
  const headline = [...leads, ...stops]
    .flatMap(({ stop }) => inPrice.filter((entry) => entry.stop === stop))
    .find(({ activity }) => activity.headline)?.activity.headline;
  const titleOf = (things: string[]) =>
    city && things.length > 0 ? t("text.title", { city, things: join(things) }) : null;
  // Spec 0040: a plan of days names the destination and its first activities in the price.
  // A listed activity with a headline of its own ("Sandboarding") comes first, as on a trip of places.
  const headlineOf = (item: { id?: string }) =>
    item.id ? (activityOf(item.id)?.headline ?? null) : null;
  const dayThings = dayPlan
    ? stops
        .flatMap(({ stop }) => activitiesOf(stop))
        .filter((item) => item.cost === "included")
        .map((item, at) => ({
          text: headlineOf(item) ?? item.text,
          first: headlineOf(item) ? 0 : 1,
          at,
        }))
        .sort((x, y) => x.first - y.first || x.at - y.at)
        .map((item) => item.text)
        .filter((text, index, all) => all.indexOf(text) === index)
        .slice(0, 3)
    : [];
  // Spec 0040: a plan of days from its own destination ("From Dahab") does not name it twice.
  const leadNames =
    dayPlan && local && dayThings.length > 0 ? [] : leads.map(({ place }) => place.label);
  const title =
    firstWithin(
      120,
      ...(dayPlan
        ? [
            titleOf([...leadNames, ...dayThings.slice(0, 2)]),
            titleOf([...leadNames, ...dayThings.slice(0, 1)]),
          ]
        : []),
      titleOf([...leadNames, ...(headline ? [headline] : [])]),
      titleOf(leadNames),
      titleOf(leadNames.slice(0, 1)),
    ) ?? "";

  const days = nights === null ? null : nights + 1;
  const hours = tripHours(a);
  const leadKey =
    days !== null
      ? "leadDays"
      : hours === null
        ? null
        : hours >= FULL_DAY_HOURS
          ? "leadFull"
          : "leadHours";
  const lead =
    leadKey && city && destination
      ? t(`text.${leadKey}${local ? "Local" : ""}`, {
          city,
          destination,
          n: formatNumber(days ?? 0, locale),
          days: counted("days", days ?? 1),
          hours: formatNumber(hours ?? 1, locale),
          duration: counted("hours", hours ?? 1),
        })
      : null;
  const sees = dayPlan && dayThings.length > 0 ? dayThings : leads.map(({ place }) => place.see);
  const mainMeals = meals.filter((meal) => meal.id !== "snack").map((meal) => mealWord(meal.id));
  const summary =
    lead && sees.length > 0
      ? firstWithin(
          160,
          mainMeals.length > 0
            ? t("text.summaryMeals", { lead, sees: join(sees), meals: join(mainMeals) })
            : null,
          t("text.summary", { lead, sees: join(sees) }),
          t("text.summary", { lead, sees: sees[0]! }),
        )
      : null;

  // ---------------------------------------------------------------- facts
  const travelers = a.groupMax === undefined ? null : counted("travelers", a.groupMax);
  const small = (a.groupMax ?? 0) <= SMALL_GROUP[overnight ? "overnight" : "day"];
  // An offer is for the people who asked, so nobody joins and there is no smallest group.
  const { offer } = options;
  const people = travelers
    ? t(`text.${offer ? "yourGroup" : small ? "smallGroup" : "group"}`, { travelers })
    : null;
  const running =
    offer || a.groupMin === undefined
      ? null
      : a.groupMin <= 1
        ? t("text.runsAlways")
        : t("text.runsFrom", { travelers: counted("travelers", a.groupMin) });
  const languageNames = (a.languages ?? []).map((id) => t(`lists.languages.${id}`));
  const effort = a.effort ? t(`lists.efforts.${a.effort}.text`) : null;

  // ---------------------------------------------------------------- highlights
  // One per place, then the other big moments, then a meal, then the group: 3 to 5, no repeats.
  const doLine = (entry: (typeof inPrice)[number]) =>
    upper(
      t("text.doAt", {
        verb: upper(entry.activity.verb),
        noun: entry.activity.noun,
        place: entry.place.label,
      }),
    );
  const highlights: string[] = [];
  const add = (line: string) => {
    if (!highlights.includes(line)) highlights.push(line);
  };
  // Spec 0040: a plan of days has no places to see; its activities in the price lead instead.
  for (const { stop } of dayPlan ? stops : []) {
    for (const item of activitiesOf(stop)) {
      if (item.cost === "included" && highlights.length < 5) add(upper(item.text));
    }
  }
  for (const { stop, place } of dayPlan ? [] : stops) {
    const best = inPrice.find((entry) => entry.stop === stop && entry.activity.headline);
    add(best ? doLine(best) : t("text.see", { see: place.see }));
  }
  for (const entry of inPrice) if (entry.activity.headline) add(doLine(entry));
  for (const entry of inPrice) if (highlights.length < 2) add(doLine(entry));
  // Spec 0035: a public trip's activities are the agency's own words; they fill the highlights up to 3.
  for (const { stop, place } of stops) {
    for (const item of typedOf(stop)) {
      if (item.cost === "included" && highlights.length < 3) {
        add(t("text.enjoyAt", { activity: item.text, place: place.label }));
      }
    }
  }
  // Spec 0040: a plan of days does not say where a meal is; it is in the trip's destination.
  const served = dayPlan
    ? meals.find((meal) => meal.id !== "snack")
    : meals.find((meal) => placeOf(meal.at));
  const servedAt = served ? (dayPlan ? placeOf(DAY_PLAN) : placeOf(served.at)) : null;
  if (served && servedAt) {
    add(
      t("text.eatAt", {
        meal: t(`lists.meals.${served.id}.having`),
        place: servedAt.label,
      }),
    );
  }
  for (const item of own) if (item.cost === "included") add(item.text);
  if (travelers && !offer) add(t("text.joinGroup", { travelers }));

  // ---------------------------------------------------------------- the plan
  const plan: PlanStep[] = [];
  const step = (over: Partial<PlanStep> & Pick<PlanStep, "title" | "text">): PlanStep => ({
    day: null,
    time: null,
    duration: null,
    ticket: null,
    extras: [],
    ...over,
  });
  /**
   * A priced activity's line: one price, or Egyptians' and non-Egyptians' (spec 0034). `step`: in the
   * plan; else in "Not included".
   */
  const priced = (
    text: string,
    item: {
      egp?: number;
      foreignEgp?: number;
      optional?: string;
      currency?: PriceCurrency;
      foreignCurrency?: PriceCurrency;
    },
    where: "step" | "out",
    key?: string,
  ): PaidLine => {
    if (item.egp === undefined) return { text, price: null };
    const two =
      item.foreignEgp !== undefined &&
      (item.foreignEgp !== item.egp ||
        (item.foreignCurrency ?? "EGP") !== (item.currency ?? "EGP"));
    // Spec 0035: an activity that is not optional is part of every booking.
    const required = online && item.optional === "no";
    const single = required
      ? "requiredPrice"
      : online
        ? "addOnPrice"
        : where === "step"
          ? "extraPrice"
          : "perPerson";
    return {
      text,
      price: two
        ? t("text.priceEgyptians", { price: money(item.egp, item.currency) })
        : t(`text.${single}`, { price: money(item.egp, item.currency) }),
      ...(two
        ? {
            foreign: t("text.priceOthers", {
              price: money(item.foreignEgp!, item.foreignCurrency),
            }),
          }
        : {}),
      ...(online ? { addOn: true } : {}),
      ...(required ? { required: true } : {}),
      ...(key ? { key } : {}),
    };
  };
  const leaves = point ?? (hotel ? "hotel" : null);
  if (city && a.start && leaves) {
    const minutes = drives ? (a.driveMinutes ?? null) : null;
    const way = both && point ? "meetOrPickup" : point ? "meet" : "pickup";
    const key = `${way}${minutes === null ? "" : "Drive"}${
      minutes !== null && (!driveTo || (firstSlug && isHome(firstSlug))) ? "Local" : ""
    }`;
    plan.push(
      step({
        day: overnight ? 1 : null,
        time: a.start,
        title: t("text.leave", { city }),
        text: t(`text.${key}`, {
          point: point ?? "",
          destination: driveTo ?? "",
          duration: minutes === null ? "" : length(minutes),
        }),
      }),
    );
  }
  for (const { stop, place, day, arrive } of stops) {
    // Spec 0040: each activity of a day is a step of its own, with its description and its price.
    if (dayPlan) {
      const items = activitiesOf(stop);
      for (const [at, item] of items.entries()) {
        plan.push(
          step({
            day: overnight ? day : null,
            title: upper(item.text),
            text: item.about ?? "",
            extras: item.cost === "extra" ? [priced(upper(item.text), item, "step")] : [],
            ...(at === items.length - 1 ? { photosOfDay: overnight ? day : 1 } : {}),
          }),
        );
      }
      continue;
    }
    const here = inPrice.filter((entry) => entry.stop === stop);
    const actions = here.map((entry) => (ar ? entry.activity.noun : entry.activity.verb));
    // The agency's own words, as typed (spec 0034), on both pages.
    for (const item of typedOf(stop)) if (item.cost === "included") actions.push(item.text);
    // Spec 0035: what the agency says each of its activities is, as typed.
    const about = typedOf(stop)
      .filter((item) => item.about)
      .map((item) => t("text.typedAbout", { activity: item.text, about: item.about! }));
    if (!overnight) {
      for (const meal of meals.filter((item) => item.at === stop.place)) {
        const line = t("text.have", { meal: t(`lists.meals.${meal.id}.having`) });
        if (meal.id === "breakfast") actions.unshift(line);
        else actions.push(line);
      }
    }
    const line = upper(place.line);
    plan.push(
      step({
        day: overnight ? day : null,
        time: arrive === null ? null : toClock(arrive),
        // Spec 0039: only an offer says how long it stays at each place.
        duration: online || stop.minutes === undefined ? null : length(stop.minutes, true),
        title: place.label,
        text: [
          actions.length > 0
            ? t("text.stop", { line, actions: join(actions) })
            : t("text.stopOnly", { line }),
          ...about,
        ].join(" "),
        ticket:
          stop.ticket === undefined
            ? null
            : stop.ticket === "extra"
              ? stop.ticketEgp === undefined
                ? null
                : t("text.ticketExtra", { price: egp(stop.ticketEgp) })
              : t(`text.${stop.ticket === "free" ? "ticketFree" : "ticketIncluded"}`),
        extras: [
          ...extra
            .filter((entry) => entry.stop === stop)
            .map((entry) => priced(upper(entry.activity.noun), entry.item, "step")),
          ...typedOf(stop)
            .filter((item) => item.cost === "extra")
            .map((item) => priced(item.text, item, "step")),
        ],
      }),
    );
  }
  if (city && a.end && a.join) {
    const back = both ? "backBoth" : hotel ? "backHotel" : "backMeeting";
    plan.push(
      step({
        day: days,
        time: a.end,
        title: t("text.back", { city }),
        text: t(`text.${back}${endsNextDay(a) ? "NextDay" : ""}`),
      }),
    );
  }

  // ---------------------------------------------------------------- in the price, and not
  const included: string[] = [];
  const notIncluded: PaidLine[] = [];
  const out = (text: string, price?: number) =>
    notIncluded.push({
      text,
      price: price === undefined ? null : t("text.perPerson", { price: egp(price) }),
    });

  const transport =
    vehicle && city && a.join
      ? t(`text.${both ? "transportBoth" : hotel ? "transportHotel" : "transport"}`, {
          city,
          vehicle,
        })
      : null;
  if (transport) included.push(transport);
  if (a.vehicle === "none" && point) out(t("text.transportOut", { point }));
  // Spec 0034: a public trip no longer asks the way between stops, so any second stop of a day says it.
  if (
    a.vehicle === "none" &&
    stops.some(({ stop, first }) => !first && (!options.offer || (stop.travel ?? 0) > 0))
  ) {
    out(t("text.betweenOut"));
  }
  const ticketPlaces = stops
    .filter(({ stop }) => stop.ticket === "included")
    .map(({ stop, place }) =>
      onDay(
        stop,
        place.label,
        others(stop).some((other) => other.ticket !== "included"),
      ),
    );
  if (ticketPlaces.length > 0) {
    included.push(t("text.tickets", { places: join([...new Set(ticketPlaces)]) }));
  }
  for (const { stop, place } of stops) {
    if (stop.ticket !== "extra") continue;
    out(
      t("text.ticketOut", { place: onDay(stop, place.label, others(stop).length > 0) }),
      stop.ticketEgp,
    );
  }
  if (languageNames.length > 0) included.push(t("text.guide", { languages: join(languageNames) }));
  if (overnight && nights !== null && a.stay) {
    // Spec 0035: a stay the agency named itself reads as typed.
    if (a.stay !== OTHER) {
      included.push(
        t("text.stay", {
          nights: counted("nights", nights),
          stay: t(`lists.stays.${a.stay}.text`),
        }),
      );
    } else if (a.stayOther) {
      included.push(t("text.stayOther", { nights: counted("nights", nights), stay: a.stayOther }));
    }
  }
  for (const meal of meals) {
    if (!meal.style) continue;
    const line = upper(t(`lists.mealStyles.${meal.style}.text`, { meal: mealWord(meal.id) }));
    // Spec 0040: a plan of days has its meals in the trip's destination.
    const at = (dayPlan ? placeOf(DAY_PLAN) : placeOf(meal.at))?.label;
    included.push(
      overnight
        ? t("text.mealDays", { line, days: counted("days", meal.times ?? 1) })
        : meal.at === ON_THE_ROAD
          ? t("text.mealRoad", { line })
          : at
            ? t("text.mealAt", { line, place: at })
            : line,
    );
  }
  if (a.drinks && a.drinks !== "none") included.push(t(`lists.drinks.${a.drinks}.text`));
  // A photo stop is on the plan already; it is listed only when the price covers little else.
  const short = included.length + inPrice.filter((e) => e.activity.code !== PHOTO_STOP).length < 4;
  for (const entry of inPrice) {
    if (entry.activity.code === PHOTO_STOP && !short) continue;
    const paidElsewhere = againOf(entry.stop, entry.item.id).some((x) => x.cost === "extra");
    const values = {
      noun: upper(entry.activity.noun),
      place: onDay(entry.stop, entry.place.label, paidElsewhere),
    };
    const line =
      entry.activity.gear && a.gear === "included"
        ? t("text.doingGear", { ...values, gear: entry.activity.gear })
        : t("text.doing", values);
    // The same thing at the same place on another day is said once.
    if (!included.includes(line)) included.push(line);
  }
  // Spec 0035: the agency's own activities in the price, as typed.
  for (const { stop, place } of stops) {
    for (const item of typedOf(stop)) {
      if (item.cost !== "included") continue;
      const line = t("text.typedIn", { activity: item.text, place: place.label });
      if (!included.includes(line)) included.push(line);
    }
  }
  // The traveler's own words, as typed, on both pages.
  for (const item of own) if (item.cost === "included") included.push(item.text);
  if (a.photography === "yes") included.push(t("text.photographer"));

  const otherMeals = (a.meals ?? []).filter((meal) => meal.cost !== "included");
  if (otherMeals.length > 0) {
    out(upper(t("text.mealsOut", { meals: join(otherMeals.map((meal) => mealWord(meal.id))) })));
  }
  if (a.drinks) out(t(`text.${a.drinks === "none" ? "drinksOut" : "drinksOther"}`));
  if (a.gear === "extra") {
    for (const activity of gearNeeded(a, options)) {
      const gear = (ar ? activity.gearAr : activity.gear) ?? "";
      out(upper(t("text.gearOut", { gear })), gearPrice(a, activity.code));
    }
  }
  // Spec 0035: an activity every traveler has is not one "if you want it".
  const outKey = (item: { optional?: string }) =>
    online && item.optional === "no" ? "requiredOut" : "extraOut";
  const addOns: AddOn[] = [];
  for (const entry of extra) {
    const text = t(`text.${outKey(entry.item)}`, {
      noun: upper(entry.activity.noun),
      place: onDay(entry.stop, entry.place.label, againOf(entry.stop, entry.item.id).length > 0),
    });
    const key = addOnKey(entry.stop, a, entry.item.id);
    const sold = online && entry.item.egp !== undefined;
    notIncluded.push(priced(text, entry.item, "out", sold ? key : undefined));
    if (sold) addOns.push(addOnOf(key, text, entry.item));
  }
  for (const { stop, place } of stops) {
    for (const [n, item] of typedOf(stop).entries()) {
      if (item.cost !== "extra") continue;
      const text = t(`text.${outKey(item)}`, { noun: item.text, place: place.label });
      const key = addOnKey(stop, a, `typed_${n + 1}`);
      const sold = online && item.egp !== undefined;
      notIncluded.push(priced(text, item, "out", sold ? key : undefined));
      if (sold) addOns.push(addOnOf(key, text, item));
    }
  }
  for (const item of own) if (item.cost === "extra") out(item.text, item.egp);
  if (a.photography === "no") out(t("text.photographerOut"));
  if (a.vehicle) out(t(`text.${drives ? "tips" : "tipsGuide"}`));

  const main = leads[0]?.place.label ?? destination ?? "";
  return {
    title,
    summary,
    from: city,
    people,
    running,
    languages:
      languageNames.length > 0 ? t("text.speaks", { languages: join(languageNames) }) : null,
    ages:
      a.minAge === undefined
        ? null
        : a.minAge > 0
          ? t("text.ages", { age: formatNumber(a.minAge, locale) })
          : t("text.allAges"),
    effort,
    highlights: highlights.slice(0, 5),
    plan,
    included,
    notIncluded,
    meals: mainMeals.length > 0 ? upper(join(mainMeals)) : null,
    bring: (a.bring ?? []).map((id) => t(`lists.bring.${id}.text`)),
    notAllowed: (a.notAllowed ?? [])
      .filter((id) => id !== "nothing")
      .map((id) => t(`lists.notAllowed.${id}`)),
    goodFor: (a.audience ?? []).map((id) => t(`lists.audiences.${id}`)),
    notSuitable: (a.notSuitable ?? [])
      .filter((id) => id !== "everyone")
      .map((id) => t(`lists.notSuitable.${id}`)),
    know: [
      ...(running ? [running] : []),
      ...(a.shopping ? [t(`lists.shopping.${a.shopping}`)] : []),
      ...(plan.some((item) => item.time) ? [t("text.estimates")] : []),
    ],
    meeting:
      both && point && city
        ? t("text.meetingOrHotel", { point, city })
        : (point ?? (hotel && city ? t("text.hotelPickup", { city }) : null)),
    ...(cityCodes.length > 1 && a.join
      ? {
          meetingIn: cityCodes.flatMap((code) => {
            const name = t(`lists.cities.${code}`);
            const row = meets(a) ? pointRows.find((item) => item.city === code) : undefined;
            const here = row ? (ar ? row.labelAr : row.label) : null;
            const text =
              both && here
                ? t("text.meetingOrHotel", { point: here, city: name })
                : (here ?? (hotel ? t("text.hotelPickup", { city: name }) : null));
            return text ? [{ city: code, text, mapUrl: row?.mapUrl || null }] : [];
          }),
        }
      : {}),
    returns: a.join ? t(`text.${both ? "backBoth" : hotel ? "backHotel" : "backMeeting"}`) : null,
    transport,
    ...(online ? { addOns } : {}),
    photos: Object.fromEntries(
      PHOTO_BOXES.map((box) => {
        // Spec 0040: a day's photos are named by their day.
        const day = boxDay(box);
        return [
          box,
          day === null
            ? t(`photoAlt.${box}`, { main })
            : t("photoAlt.day", { main, day: formatNumber(day, locale) }),
        ];
      }),
    ) as Record<PhotoBox, string>,
  };
}

/**
 * "2 hours 30 minutes". `alone`: on its own, not after "about" or "for" (Arabic writes "two hours"
 * differently there).
 */
export function minutesText(t: Words, locale: AppLocale, minutes: number, alone = false): string {
  const counted = (key: "hours" | "minutes", count: number) =>
    t(`text.${key}${alone ? "Alone" : ""}`, { count, n: formatNumber(count, locale) });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return counted("minutes", rest);
  if (rest === 0) return counted("hours", hours);
  return t("text.hoursMinutes", {
    hours: counted("hours", hours),
    minutes: counted("minutes", rest),
  });
}

/**
 * Spec 0034: the key of an activity travelers can add, as `private.trip_add_ons` builds it from the
 * live answers: the stop's place in the agency's list, from 1, and the activity (`typed_<n>` for the
 * agency's own words).
 */
export function addOnKey(stop: Stop, answers: Answers, id: string): string {
  return `${(answers.stops ?? []).indexOf(stop) + 1}:${id}`;
}

function addOnOf(
  key: string,
  text: string,
  item: {
    egp?: number;
    foreignEgp?: number;
    optional?: string;
    currency?: PriceCurrency;
    foreignCurrency?: PriceCurrency;
  },
): AddOn {
  // One price for everyone is in one currency (`private.trip_add_ons` reads it the same way).
  const currency = item.currency ?? "EGP";
  const foreignCurrency =
    item.foreignEgp === undefined ? currency : (item.foreignCurrency ?? "EGP");
  return {
    key,
    text,
    egp: item.egp!,
    foreignEgp: item.foreignEgp ?? item.egp!,
    ...(item.optional === "no" ? { required: true } : {}),
    ...(currency !== "EGP" ? { currency } : {}),
    ...(foreignCurrency !== "EGP" ? { foreignCurrency } : {}),
  };
}

/** The first text that fits, from the fullest to the shortest. */
function firstWithin(max: number, ...texts: (string | null)[]): string | null {
  return texts.find((text): text is string => text !== null && text.length <= max) ?? null;
}
