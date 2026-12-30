import type { Answers } from "@/lib/trips/standard/answers";
import type { OfferRules } from "@/lib/trips/standard/lists";
import type { GroupType } from "./groups";

// How a request shapes the standard trip form (spec 0033 AC-8): what it already answered is filled in and
// never asked, what it wished for is where the answers start. `private.custom_offer_missing` checks the
// same rules again when an offer is sent; both sides are tested on the same cases.

/** What the rules need to know of a request, and what its agency may choose from. */
export type OfferRequest = {
  city: string;
  nights: number;
  groupType: GroupType;
  adults: number;
  childAges: readonly number[];
  activities: readonly { id: string }[];
  ownActivities: readonly string[];
  stay: string | null;
  /** Destinations (slugs) the stops may be in, those the traveler named, and the days it may leave. */
  offerPlaces: readonly string[];
  namedPlaces: readonly string[];
  offerDates: readonly string[];
};

/** "Good for" follows from the group (mirrored by `private.custom_offer_audience`). */
export const OFFER_AUDIENCE = {
  family: "families",
  youth: "adults",
  couple: "couples",
  solo: "solo",
  friends: "groups",
} as const satisfies Record<GroupType, NonNullable<Answers["audience"]>[number]>;

/** The answers the request gives itself. */
export function fixedAnswers(request: OfferRequest): Answers {
  const people = request.adults + request.childAges.length;
  return {
    city: request.city as Answers["city"],
    ...(request.nights === 0 ? { length: "day" } : { length: "overnight", nights: request.nights }),
    groupMax: people,
    groupMin: people,
    audience: [OFFER_AUDIENCE[request.groupType]],
    // One day to choose from is no question, and neither is the price of one person or "the group".
    ...(request.offerDates.length === 1 ? { date: request.offerDates[0] } : {}),
    ...(people === 1 ? { priceBasis: "person" } : {}),
  };
}

export function offerRules(request: OfferRequest): OfferRules {
  return {
    places: request.offerPlaces,
    named: request.namedPlaces,
    dates: request.offerDates,
    adults: request.adults,
    childAges: request.childAges,
    wanted: request.activities.map((activity) => activity.id),
    own: request.ownActivities,
    locked: Object.keys(fixedAnswers(request)),
  };
}

/** What the form opens with: the draft, the traveler's place to sleep until the agency picks one, and what is fixed. */
export function offerAnswers(request: OfferRequest, draft: Answers): Answers {
  const stay = request.nights > 0 ? request.stay : null;
  return { ...(stay ? { stay: stay as Answers["stay"] } : {}), ...draft, ...fixedAnswers(request) };
}

/** Who pays which price: children up to `childMaxAge` pay less, older ones count as adults (AC-9). */
export function offerPeople(
  { adults, childAges }: Pick<OfferRequest, "adults" | "childAges">,
  childMaxAge: number | null | undefined,
): { adults: number; children: number } {
  const older = childMaxAge ? childAges.filter((age) => age > childMaxAge).length : 0;
  return { adults: adults + older, children: childAges.length - older };
}

/** The total for this group in EGP, as the form shows it; the database computes what is stored. */
export function offerTotal(
  request: Pick<OfferRequest, "adults" | "childAges">,
  answers: Answers,
): number | null {
  if (answers.priceBasis === "group") return answers.groupPrice ?? null;
  if (answers.price === undefined) return null;
  const less = answers.children === "less";
  if (less && (answers.childPrice === undefined || answers.childMaxAge === undefined)) return null;
  const people = offerPeople(request, less ? answers.childMaxAge : null);
  return (
    people.adults * answers.price + people.children * (less ? answers.childPrice! : answers.price)
  );
}
