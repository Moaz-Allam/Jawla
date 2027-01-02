// The closed lists of the standard trip form (spec 0031). Only ids and rules live here: every word a
// person reads is in `messages/trip-form.<locale>.json` under `lists`. Places, activities, and meeting
// points come from the database (`trip_options`, kept by admins), because they differ per destination.
// Adding a value: add the id here, its words in both message files, and nothing else.

export const CITIES = [
  "cairo",
  "giza",
  "alexandria",
  "fayoum",
  "hurghada",
  "marsa_alam",
  "sharm_el_sheikh",
  "dahab",
  "luxor",
  "aswan",
  "siwa",
] as const;
export const LENGTHS = ["day", "overnight"] as const;
export const STAYS = [
  "camp_shared",
  "camp_private",
  "eco_lodge",
  "hotel3",
  "hotel4",
  "hotel5",
  "boat_cabin",
] as const;
/** Spec 0035: the stay, or the stop's place, the agency names itself. */
export const OTHER = "other";
/**
 * Spec 0040 (owner 2027-01-02): a public trip's plan has no places. Each day is one stop with this code,
 * and its activities, in order, are the stop's `typed` list (a list activity keeps its `id`).
 */
export const DAY_PLAN = "day";
/** Spec 0035: a trip's stays: the list, or anything else in the agency's own words (`stayOther`). */
export const TRIP_STAYS = [...STAYS, OTHER] as const;
export const LANGUAGES = ["en", "ar", "de", "fr", "it", "es", "ru"] as const;
export const EFFORTS = ["easy", "moderate", "hard"] as const;
/** The page's "Suitable for" values (owner 2026-12-21), the same as `trips.audience`. */
export const AUDIENCES = ["adults", "families", "solo", "couples", "groups"] as const;
export const NOT_SUITABLE = [
  "pregnant",
  "heart",
  "back",
  "wheelchair",
  "strollers",
  "non_swimmers",
  "everyone",
] as const;
export const YES_NO = ["yes", "no"] as const;
/** How travelers join: `both` lets each booking pick (owner 2026-12-30: checkboxes). */
export const JOINS = ["meeting", "hotel", "both"] as const;
export const VEHICLES = ["minibus", "bus", "car", "four_by_four", "none"] as const;
export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export const MEAL_STYLES = ["village", "bedouin", "bbq", "restaurant", "box"] as const;
/** A meal served on the drive instead of at a stop. */
export const ON_THE_ROAD = "road";
export const DRINKS = ["water_tea", "water", "none"] as const;
export const GEAR = ["included", "extra"] as const;
export const BRING = [
  "id",
  "closed_shoes",
  "sandals",
  "comfy",
  "hat",
  "sunglasses",
  "sunscreen",
  "jacket",
  "swimwear",
  "towel",
  "backpack",
  "power_bank",
  "snacks",
  "cash",
  "medicine",
] as const;
/** Every traveler needs it, so nobody can untick it. */
export const BRING_ALWAYS = ["id"] as const;
export const NOT_ALLOWED = [
  "alcohol",
  "smoking",
  "pets",
  "large_bags",
  "drones",
  "touching_coral",
  "nothing",
] as const;
export const CHILDREN = ["same", "less"] as const;
export const TICKETS = ["included", "free", "extra"] as const;
export const COSTS = ["included", "extra"] as const;
/**
 * Spec 0039 (owner 2026-12-31): the currency an activity's price is in. Some places charge in dollars
 * or euros; Leal still charges cards in pounds, at the exchange rate when the traveler books. EGP when
 * the answer is empty.
 */
export const PRICE_CURRENCIES = ["EGP", "USD", "EUR"] as const;
export type PriceCurrency = (typeof PRICE_CURRENCIES)[number];

/** Why an admin sent a photo back (`trip_media.reject_reason`). */
export const REJECT_REASONS = [
  "text",
  "logo",
  "not_real",
  "no_people",
  "unclear",
  "wrong_box",
  "repeated",
  "private",
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

// ---------------------------------------------------------------- photos

/** Spec 0040: a public trip's photos: a cover, and up to `dayMax` under each day of its plan. */
export const PHOTO_RULES = { min: 6, goal: 10, max: 15, dayMax: 5, minWidth: 1280 } as const;

/** The most days a trip has (14 nights), each with a box of photos (spec 0040). */
export const DAY_BOXES = Array.from({ length: 15 }, (_, at) => `day_${at + 1}` as const);
export type DayBox = `day_${number}`;
/** Spec 0040: the messages key of a box (`boxes.<key>`), and its day for a day's photos. */
export function boxWords(box: string): { key: string; values: { n: string } } {
  const day = boxDay(box);
  return day === null
    ? { key: box, values: { n: "" } }
    : { key: "day", values: { n: String(day) } };
}
/** The day of a day box, from 1, or null. */
export function boxDay(box: string | null): number | null {
  const match = /^day_(\d{1,2})$/.exec(box ?? "");
  return match ? Number(match[1]) : null;
}

/** Spec 0040: `more` and each day hold several photos, so a new one replaces none of them. */
export function holdsMany(box: string | null): boolean {
  return box === "more" || boxDay(box) !== null;
}

/**
 * In gallery order. `more` takes any number of extra photos and is never asked for. Spec 0040: a
 * public trip asks for the cover and each day's photos; the other boxes stay for pages made before.
 */
export const PHOTO_BOXES = [
  "cover",
  ...DAY_BOXES,
  "place",
  "activity",
  "group",
  "second_place",
  "food",
  "room",
  "vehicle",
  "more",
] as const;
export type PhotoBox = (typeof PHOTO_BOXES)[number];
/** The picture must show travelers. */
export const BOXES_WITH_PEOPLE: readonly PhotoBox[] = ["cover", "activity", "group", ...DAY_BOXES];

// ---------------------------------------------------------------- limits

/** An offer's price: for each person, or one for the whole group (spec 0033 AC-9). */
export const PRICE_BASES = ["person", "group"] as const;
/** One answer for each activity the traveler wrote (spec 0033 AC-8). */
export const OWN_COSTS = ["included", "extra", "no"] as const;

export const LIMITS = {
  groupMax: { min: 2, max: 60 },
  nights: { min: 1, max: 14 },
  minAge: { min: 0, max: 21 },
  childMaxAge: { min: 1, max: 17 },
  driveMinutes: { min: 5, max: 900 },
  stopMinutes: { min: 10, max: 900 },
  /** From the stop before. 0: it is right there. No longer asked (spec 0034); old answers keep it. */
  travelMinutes: { min: 0, max: 600 },
  egp: { min: 1, max: 1_000_000 },
  /** The longest trip has 15 days, and every day has a stop. */
  stops: 20,
  doing: 12,
  /** The page's extra costs list holds 15 lines. */
  paidLines: 15,
  bring: 4,
  /**
   * Spec 0034: activities an agency types itself, per stop, and their length. Spec 0035: on a public
   * trip every new activity is typed, so a stop takes as many as it took from the list.
   */
  typed: 12,
  typedText: { min: 2, max: 60 },
  /** Spec 0040: an activity's name is at most 10 words; more goes in its description. */
  typedWords: 10,
  /** Spec 0035: a typed activity's short description, a typed place's name, a typed stay. */
  typedAbout: { min: 2, max: 200 },
  ownName: { min: 2, max: 60 },
  /** Spec 0034: dates planned in the Pricing step before the trip is live. */
  plannedDates: 30,
} as const;

// ---------------------------------------------------------------- the database lists

/** `off`: an admin switched it off. A trip that already uses it keeps it; nobody else can pick it. */
type Listed = { code: string; label: string; labelAr: string; off?: boolean };

export type PlaceOption = Listed & {
  /** The destination's slug. */
  destination: string;
  line: string;
  lineAr: string;
  see: string;
  seeAr: string;
  do: string[];
};
export type ActivityOption = Listed & {
  verb: string;
  noun: string;
  nounAr: string;
  headline?: string;
  headlineAr?: string;
  gear?: string;
  gearAr?: string;
  /** Never sold as an extra (a sunset, free time). */
  free?: boolean;
  bring: string[];
};
export type MeetingPointOption = Listed & {
  city: string;
  mapUrl: string;
};
export type DestinationOption = { slug: string; name: string; nameAr: string | null };

export type TripOptions = {
  destinations: DestinationOption[];
  places: PlaceOption[];
  activities: ActivityOption[];
  meetingPoints: MeetingPointOption[];
  /** Set when the form writes an offer for one traveler's request instead of a public trip. */
  offer?: OfferRules;
};

/** What a custom trip request asks of the form (spec 0033 AC-8). Built by `offerRules`. */
export type OfferRules = {
  /** Destinations (slugs) the stops may be in, and those the traveler named: each needs a stop. */
  places: readonly string[];
  named: readonly string[];
  /** Days the trip may leave on (YYYY-MM-DD). */
  dates: readonly string[];
  adults: number;
  childAges: readonly number[];
  /** Leal's activities the traveler picked, and the ones they wrote themselves, as typed. */
  wanted: readonly string[];
  own: readonly string[];
  /** Questions the request already answered: the form shows them as facts and never asks. */
  locked: readonly string[];
};
