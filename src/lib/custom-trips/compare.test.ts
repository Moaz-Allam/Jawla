import { describe, expect, it } from "vitest";
import { activitiesMatched, offerDifferences, sortOffers } from "./compare";
import { offersPath, parseOffersView } from "./paths";

// Spec 0033 AC-8, AC-12, AC-13: what the traveler reads about an offer beside their request.

const asked = {
  tripDate: "2027-02-01",
  stay: "hotel4",
  activities: [{ id: "snorkel" }, { id: "boat" }],
  ownActivities: ["Birthday dinner", "See a wedding"],
};
type Offer = Parameters<typeof offerDifferences>[1];
const offer: Offer = {
  date: "2027-02-01",
  answers: {
    stay: "hotel4",
    stops: [
      { place: "a", doing: [{ id: "snorkel", cost: "included" }] },
      { place: "b", doing: [{ id: "boat", cost: "extra", egp: 100 }] },
    ],
  },
  own: [
    { n: 1, cost: "included" },
    { n: 2, cost: "extra", egp: 50 },
  ],
};

describe("where an offer differs", () => {
  it("says nothing when all of it is there, paid extra or not", () => {
    expect(offerDifferences(asked, offer)).toEqual({
      date: false,
      stay: null,
      missing: [],
      notPossible: [],
    });
    expect(activitiesMatched(asked, offer)).toEqual({ have: 4, of: 4 });
  });

  it("names the other day, the other bed, and what is not there", () => {
    const other: Offer = {
      date: "2027-02-02",
      answers: { stay: "hotel5", stops: [offer.answers.stops![0]!] },
      own: [
        { n: 1, cost: "included" },
        { n: 2, cost: "no" },
      ],
    };
    expect(offerDifferences(asked, other)).toEqual({
      date: true,
      stay: "hotel5",
      missing: ["boat"],
      notPossible: ["See a wedding"],
    });
    expect(activitiesMatched(asked, other)).toEqual({ have: 2, of: 4 });
  });

  it("no wish for a bed is no difference", () => {
    expect(offerDifferences({ ...asked, stay: null }, offer).stay).toBeNull();
  });
});

describe("the list of offers", () => {
  it("sorts by the total and keeps equal ones newest first", () => {
    const offers = [
      { id: "new", totalPiasters: 300 },
      { id: "mid", totalPiasters: 100 },
      { id: "old", totalPiasters: 100 },
    ];
    expect(sortOffers(offers, "newest").map((item) => item.id)).toEqual(["new", "mid", "old"]);
    expect(sortOffers(offers, "price").map((item) => item.id)).toEqual(["mid", "old", "new"]);
    expect(offers[0]!.id).toBe("new");
  });

  it("keeps the order and the open offer in the address, and nothing else", () => {
    const id = "c0000000-0000-4000-8000-000000000001";
    expect(offersPath({ sort: "newest" })).toBe("/custom-trips");
    expect(offersPath({ sort: "price", offer: id })).toBe(`/custom-trips?sort=price&offer=${id}`);
    expect(parseOffersView({ sort: "price", offer: id })).toEqual({ sort: "price", offer: id });
    expect(parseOffersView({ sort: "best", offer: "//evil.example" })).toEqual({
      sort: "newest",
      offer: null,
    });
    expect(parseOffersView({ offer: [id, id] }).offer).toBeNull();
  });
});
