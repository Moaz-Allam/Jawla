import { type Answers, offerAnswersSchema } from "@/lib/trips/standard/answers";
import type { OfferRequest } from "./offer-rules";

// The request of the database test: 2 adults with children of 4 and 13, two nights from Cairo.
export const request: OfferRequest = {
  city: "cairo",
  nights: 2,
  groupType: "family",
  adults: 2,
  childAges: [4, 13],
  activities: [{ id: "guided_visit" }, { id: "balloon" }],
  ownActivities: ["Cook with a local family", "See a wedding"],
  stay: "hotel4",
  offerPlaces: ["aswan", "luxor"],
  namedPlaces: ["aswan", "luxor"],
  offerDates: ["2027-02-01", "2027-02-02"],
};
/** A finished form for it. */
export const whole: Answers = offerAnswersSchema.parse({
  ...{ city: "cairo", length: "overnight", nights: 2, stay: "hotel4", start: "07:00" },
  ...{ end: "20:00", groupMax: 4, groupMin: 4, languages: ["en"], minAge: 0, effort: "easy" },
  ...{ audience: ["families"], notSuitable: ["everyone"], shopping: "no", join: "hotel" },
  ...{ vehicle: "car", ac: "yes", driveMinutes: 480, drinks: "water", photography: "no" },
  meals: [
    { id: "breakfast", cost: "extra" },
    { id: "lunch", cost: "extra" },
    { id: "dinner", cost: "extra" },
    { id: "snack", cost: "extra" },
  ],
  stops: [
    {
      ...{ place: "karnak", day: 1, minutes: 120, ticket: "extra", ticketEgp: 600, main: true },
      doing: [{ id: "guided_visit", cost: "included" }],
    },
    {
      ...{ place: "philae", day: 2, minutes: 120, ticket: "included" },
      doing: [{ id: "guided_visit", cost: "included" }],
    },
    {
      ...{ place: "elephantine", day: 3, minutes: 60, ticket: "free" },
      doing: [{ id: "walk", cost: "included" }],
    },
  ],
  ...{ bring: ["id", "hat", "comfy", "sunscreen"], notAllowed: ["nothing"], date: "2027-02-01" },
  ...{ priceBasis: "person", price: 5000, children: "less", childPrice: 3000, childMaxAge: 11 },
  own: [
    { n: 1, cost: "extra", egp: 400 },
    { n: 2, cost: "no" },
  ],
});
