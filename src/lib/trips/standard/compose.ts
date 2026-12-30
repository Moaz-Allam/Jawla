import type { AppLocale } from "@/i18n/routing";
import { formatEgp, formatNumber, localeTag } from "../format";
import type { Answers, Doing, Stop } from "./answers";
import { ON_THE_ROAD, PHOTO_BOXES, type PhotoBox, type TripOptions } from "./lists";
import { destinationsOf, gearNeeded, gearPrice, meets, ownActivities, picksUp } from "./questions";
import { endsNextDay, hasVehicle, timedStops, toClock, tripHours } from "./times";

// The writer of the standard trip page (spec 0031): answers in, every sentence of the page out, in one
// language. An unanswered question leaves its line out, so the same function draws the form's preview.
// The server stores the result on the trip in English and Arabic; no agency text passes through here.

/** `t` over `messages/trip-form.<locale>.json`. */
export type Words = (key: string, values?: Record<string, string | number>) => string;

export type PlanStep = {
  /** Overnight trips: the day, from 1. */
  day: number | null;
  /** HH:MM, on the first day only: later days have no clock. */
  time: string | null;
  /** How long the stop is. */
  duration: string | null;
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
};

/**
 * Spec 0034: an activity travelers can add when they book, priced per person in whole EGP. `key` names
 * it on the booking (`private.trip_add_ons` builds the same keys from the live answers).
 */
export type AddOn = { key: string; text: string; egp: number; foreignEgp: number };

export type StandardPage = {
  title: string;
  summary: string | null;
  /** The city the trip leaves from. */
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
  const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const egp = (value: number) => formatEgp(value * 100, locale);
  const counted = (key: string, count: number) =>
    t(`text.${key}`, { count, n: formatNumber(count, locale) });
  const length = (minutes: number, alone = false) => minutesText(t, locale, minutes, alone);

  const placeOf = (code: string | undefined) => {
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
  const city = a.city ? t(`lists.cities.${a.city}`) : null;
  const nameOf = (slug: string) => {
    const row = options.destinations.find((item) => item.slug === slug);
    return row ? [ar ? (row.nameAr ?? row.name) : row.name] : [];
  };
  const isHome = (slug: string) => a.city?.replaceAll("_", "-") === slug;
  const slugs = destinationsOf(a, options);
  const names = slugs.flatMap(nameOf);
  const destination = names.length > 0 ? join(names) : null;
  // "From Dahab: ..." on a Dahab trip never says "to Dahab" again.
  const local = slugs.length === 1 && isHome(slugs[0]!);
  const pointRow = options.meetingPoints.find((item) => item.code === a.meetingPoint);
  const point = meets(a) && pointRow ? (ar ? pointRow.labelAr : pointRow.label) : null;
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
    const place = placeOf(item.stop.place);
    return place ? [{ ...item, place }] : [];
  });
  // The drive goes to the first stop: on an offer with several places, that one is named.
  const firstSlug = options.offer
    ? options.places.find((item) => item.code === stops[0]?.stop.place)?.destination
    : a.destination;
  const driveTo = firstSlug ? (nameOf(firstSlug)[0] ?? null) : null;
  const own = ownActivities(a, options);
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
    stops.map((item) => item.stop).filter((item) => item !== stop && item.place === stop.place);
  const againOf = (stop: Stop, id: string): Doing[] =>
    others(stop).flatMap((item) => item.doing.filter((other) => other.id === id));
  const meals = (a.meals ?? []).filter((meal) => meal.cost === "included");
  const mealWord = (id: string) => t(`lists.meals.${id}.word`);

  // ---------------------------------------------------------------- title and summary
  const leads = [...stops]
    .sort((x, y) => Number(y.stop.main ?? false) - Number(x.stop.main ?? false))
    .filter(
      (item, index, all) =>
        all.findIndex((other) => other.stop.place === item.stop.place) === index,
    )
    .slice(0, 2);
  // The big moment of the main place, else of the next place on the plan.
  const headline = [...leads, ...stops]
    .flatMap(({ stop }) => inPrice.filter((entry) => entry.stop === stop))
    .find(({ activity }) => activity.headline)?.activity.headline;
  const titleOf = (things: string[]) =>
    city && things.length > 0 ? t("text.title", { city, things: join(things) }) : null;
  const leadNames = leads.map(({ place }) => place.label);
  const title =
    firstWithin(
      120,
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
  const sees = leads.map(({ place }) => place.see);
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
  for (const { stop, place } of stops) {
    const best = inPrice.find((entry) => entry.stop === stop && entry.activity.headline);
    add(best ? doLine(best) : t("text.see", { see: place.see }));
  }
  for (const entry of inPrice) if (entry.activity.headline) add(doLine(entry));
  for (const entry of inPrice) if (highlights.length < 2) add(doLine(entry));
  const served = meals.find((meal) => placeOf(meal.at));
  if (served) {
    add(
      t("text.eatAt", {
        meal: t(`lists.meals.${served.id}.having`),
        place: placeOf(served.at)!.label,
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
  const typedOf = (stop: Stop) => (options.offer ? [] : (stop.typed ?? []));
  /**
   * A priced activity's line: one price, or Egyptians' and non-Egyptians' (spec 0034). `step`: in the
   * plan; else in "Not included".
   */
  const priced = (
    text: string,
    item: { egp?: number; foreignEgp?: number },
    where: "step" | "out",
  ): PaidLine => {
    if (item.egp === undefined) return { text, price: null };
    const two = item.foreignEgp !== undefined && item.foreignEgp !== item.egp;
    const single = online ? "addOnPrice" : where === "step" ? "extraPrice" : "perPerson";
    return {
      text,
      price: two
        ? t("text.priceEgyptians", { price: egp(item.egp) })
        : t(`text.${single}`, { price: egp(item.egp) }),
      ...(two ? { foreign: t("text.priceOthers", { price: egp(item.foreignEgp!) }) } : {}),
      ...(online ? { addOn: true } : {}),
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
    const here = inPrice.filter((entry) => entry.stop === stop);
    const actions = here.map((entry) => (ar ? entry.activity.noun : entry.activity.verb));
    // The agency's own words, as typed and approved (spec 0034), on both pages.
    for (const item of typedOf(stop)) if (item.cost === "included") actions.push(item.text);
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
        duration: stop.minutes === undefined ? null : length(stop.minutes, true),
        title: place.label,
        text:
          actions.length > 0
            ? t("text.stop", { line, actions: join(actions) })
            : t("text.stopOnly", { line }),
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
    included.push(
      t("text.stay", { nights: counted("nights", nights), stay: t(`lists.stays.${a.stay}.text`) }),
    );
  }
  for (const meal of meals) {
    if (!meal.style) continue;
    const line = upper(t(`lists.mealStyles.${meal.style}.text`, { meal: mealWord(meal.id) }));
    const at = placeOf(meal.at)?.label;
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
  const addOns: AddOn[] = [];
  for (const entry of extra) {
    const text = t("text.extraOut", {
      noun: upper(entry.activity.noun),
      place: onDay(entry.stop, entry.place.label, againOf(entry.stop, entry.item.id).length > 0),
    });
    notIncluded.push(priced(text, entry.item, "out"));
    if (online && entry.item.egp !== undefined) {
      addOns.push(addOnOf(addOnKey(entry.stop, a, entry.item.id), text, entry.item));
    }
  }
  for (const { stop, place } of stops) {
    for (const [n, item] of typedOf(stop).entries()) {
      if (item.cost !== "extra") continue;
      const text = t("text.extraOut", { noun: item.text, place: place.label });
      notIncluded.push(priced(text, item, "out"));
      if (online && item.egp !== undefined) {
        addOns.push(addOnOf(addOnKey(stop, a, `typed_${n + 1}`), text, item));
      }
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
    returns: a.join ? t(`text.${both ? "backBoth" : hotel ? "backHotel" : "backMeeting"}`) : null,
    transport,
    ...(online ? { addOns } : {}),
    photos: Object.fromEntries(
      PHOTO_BOXES.map((box) => [box, t(`photoAlt.${box}`, { main })]),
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

function addOnOf(key: string, text: string, item: { egp?: number; foreignEgp?: number }): AddOn {
  return { key, text, egp: item.egp!, foreignEgp: item.foreignEgp ?? item.egp! };
}

/** The first text that fits, from the fullest to the shortest. */
function firstWithin(max: number, ...texts: (string | null)[]): string | null {
  return texts.find((text): text is string => text !== null && text.length <= max) ?? null;
}
