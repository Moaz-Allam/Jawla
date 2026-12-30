import type { Answers } from "@/lib/trips/standard/answers";

// Where an offer differs from what its traveler asked (spec 0033 AC-8, AC-12): facts only, never a
// verdict. Read by the traveler's cards and full view.

type Asked = {
  tripDate: string;
  stay: string | null;
  activities: readonly { id: string }[];
  ownActivities: readonly string[];
};
type Offered = {
  date: string;
  answers: Pick<Answers, "stops" | "stay">;
  own: NonNullable<Answers["own"]>;
};

export type OfferDifferences = {
  /** The offer leaves on another day. */
  date: boolean;
  /** Another place to sleep: its code. */
  stay: string | null;
  /** Codes of picked activities that are nowhere on the plan. */
  missing: string[];
  /** The traveler's own activities the agency cannot do, as typed. */
  notPossible: string[];
};

export function offerDifferences(asked: Asked, offer: Offered): OfferDifferences {
  const planned = new Set(
    (offer.answers.stops ?? []).flatMap((stop) => stop.doing.map((item) => item.id)),
  );
  return {
    date: offer.date !== asked.tripDate,
    stay:
      asked.stay && offer.answers.stay && offer.answers.stay !== asked.stay
        ? offer.answers.stay
        : null,
    missing: asked.activities.map((item) => item.id).filter((id) => !planned.has(id)),
    notPossible: asked.ownActivities.filter(
      (_, index) => (offer.own.find((item) => item.n === index + 1)?.cost ?? "no") === "no",
    ),
  };
}

/** "5 of 6 activities you asked for", in the price or paid extra. */
export function activitiesMatched(asked: Asked, offer: Offered): { have: number; of: number } {
  const { missing, notPossible } = offerDifferences(asked, offer);
  const of = asked.activities.length + asked.ownActivities.length;
  return { have: of - missing.length - notPossible.length, of };
}

export const OFFER_SORTS = ["newest", "price"] as const;
export type OfferSort = (typeof OFFER_SORTS)[number];

/** Newest first as they come; or the lowest total first, equal totals staying newest first. */
export function sortOffers<T extends { totalPiasters: number }>(offers: T[], sort: OfferSort): T[] {
  return sort === "price" ? [...offers].sort((a, b) => a.totalPiasters - b.totalPiasters) : offers;
}
