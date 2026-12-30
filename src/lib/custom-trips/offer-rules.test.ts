import { describe, expect, it } from "vitest";
import { platform } from "@/config/platform";
import { type Answers, answersSchema, offerAnswersSchema } from "@/lib/trips/standard/answers";
import { compose } from "@/lib/trips/standard/compose";
import { deriveFields } from "@/lib/trips/standard/derive";
import type { TripOptions } from "@/lib/trips/standard/lists";
import optionsFixture from "@/lib/trips/standard/options.fixture.json";
import {
  chaptersOf,
  clashes,
  isComplete,
  openQuestions,
  shownQuestions,
  withoutUnasked,
} from "@/lib/trips/standard/questions";
import { tripWords } from "@/lib/trips/standard/words";
import { request, whole } from "./offer.fixture";
import {
  fixedAnswers,
  offerAnswers,
  offerPeople,
  type OfferRequest,
  offerRules,
  offerTotal,
} from "./offer-rules";

// Spec 0033 AC-8, AC-9: the standard form for one request. The cases of `private.custom_offer_missing` in
// supabase/tests/database/200_custom_trip_offers.test.sql are the ones under "what an offer must hold".

const words = { en: await tripWords("en"), ar: await tripWords("ar") };

const optionsFor = (of: OfferRequest): TripOptions => ({
  ...(optionsFixture as TripOptions),
  offer: offerRules(of),
});
const options = optionsFor(request);

/** What is open or in the way, as question ids. */
function missing(change: Partial<Answers>, of = request): string[] {
  const on = optionsFor(of);
  const answers = withoutUnasked({ ...whole, ...change }, on);
  return [
    ...new Set([
      ...openQuestions(answers, on).map((question) => question.id),
      ...clashes(answers, on).map((clash) => clash.question),
    ]),
  ];
}

describe("what an offer must hold", () => {
  it("is the whole form", () => {
    expect(missing({})).toEqual([]);
    expect(isComplete(whole, options)).toBe(true);
  });

  it("has a price for each person, or one for the group", () => {
    expect(missing({ priceBasis: undefined })).toEqual(["priceBasis"]);
    expect(missing({ price: undefined })).toContain("price");
    expect(missing({ priceBasis: "group" })).toEqual(["groupPrice"]);
    expect(missing({ priceBasis: "group", groupPrice: 15_000 })).toEqual([]);
  });

  it("welcomes the youngest child, on a day the traveler can come", () => {
    expect(missing({ minAge: 5 })).toEqual(["minAge"]);
    expect(missing({ minAge: 4 })).toEqual([]);
    expect(missing({ date: undefined })).toEqual(["date"]);
    expect(missing({ date: "2027-02-05" })).toEqual(["date"]);
  });

  it("stops in every place the traveler named and nowhere else", () => {
    const [karnak, philae, elephantine] = whole.stops!;
    expect(missing({ stops: [karnak!, { ...karnak!, place: "luxor_temple", day: 2 }] })).toContain(
      "stops",
    );
    const elsewhere = { ...philae!, place: "blue_hole" };
    expect(missing({ stops: [karnak!, elsewhere, elephantine!] })).toContain("stops");
    // Without named places the agency chooses among its own, and need not use them all.
    const open = { ...request, namedPlaces: [], offerPlaces: ["luxor", "aswan", "siwa"] };
    expect(missing({}, open)).toEqual([]);
  });

  it("can be finished for the longest request, with a stop on each of its 15 days", () => {
    const nights = platform.customTrips.maxNights;
    const long = { ...request, nights };
    const stops = Array.from({ length: nights + 1 }, (_, index) => ({
      ...whole.stops![index % 2]!,
      day: index + 1,
      main: index === 0,
    }));
    expect(missing({ nights, stops }, long)).toEqual([]);
    expect(offerAnswersSchema.safeParse({ ...whole, nights, stops }).success).toBe(true);
  });

  it("answers each activity the traveler wrote", () => {
    expect(missing({ own: undefined })).toEqual(["own"]);
    expect(missing({ own: [{ n: 1, cost: "no" }] })).toEqual(["own"]);
    expect(
      missing({
        own: [
          { n: 1, cost: "extra" },
          { n: 2, cost: "no" },
        ],
      }),
    ).toEqual(["own"]);
    // What nobody asked goes, and only an extra keeps a price.
    const kept = withoutUnasked(
      {
        ...whole,
        own: [
          { n: 3, cost: "no" },
          { n: 2, cost: "no", egp: 5 },
          { n: 1, cost: "included" },
        ],
      },
      options,
    );
    expect(kept.own).toEqual([
      { n: 1, cost: "included" },
      { n: 2, cost: "no" },
    ]);
  });
});

describe("what the request gives", () => {
  it("fills in and never asks what the traveler fixed", () => {
    expect(fixedAnswers(request)).toEqual({
      city: "cairo",
      length: "overnight",
      nights: 2,
      groupMax: 4,
      groupMin: 4,
      audience: ["families"],
    });
    const shown = shownQuestions(whole, options).map((question) => question.id);
    for (const id of [
      "destination",
      "city",
      "length",
      "nights",
      "groupMax",
      "groupMin",
      "audience",
    ])
      expect(shown, id).not.toContain(id);
    for (const id of ["date", "stay", "stops", "own", "priceBasis"]) expect(shown).toContain(id);
  });

  it("fixes the day when there is one, and the way a single traveler pays", () => {
    const solo: OfferRequest = {
      ...request,
      ...{ groupType: "solo", adults: 1, childAges: [], nights: 0, offerDates: ["2027-02-01"] },
    };
    expect(fixedAnswers(solo)).toEqual({
      city: "cairo",
      length: "day",
      groupMax: 1,
      groupMin: 1,
      audience: ["solo"],
      date: "2027-02-01",
      priceBasis: "person",
    });
    const on = optionsFor(solo);
    expect(shownQuestions(fixedAnswers(solo), on).map((question) => question.id)).not.toContain(
      "date",
    );
    expect(chaptersOf(on)).toContain("photos");
  });

  it("opens with the wish for a place to sleep, which the agency may change", () => {
    expect(offerAnswers(request, {}).stay).toBe("hotel4");
    expect(offerAnswers(request, { stay: "camp" as Answers["stay"] }).stay).toBe("camp");
    expect(offerAnswers({ ...request, nights: 0 }, {}).stay).toBeUndefined();
    // A saved draft never brings back what the request fixes.
    expect(offerAnswers(request, { groupMax: 9 }).groupMax).toBe(4);
  });

  it("keeps offer answers out of a public trip's form", () => {
    expect(answersSchema.safeParse({ priceBasis: "group" }).success).toBe(false);
    expect(offerAnswersSchema.safeParse({ priceBasis: "group" }).success).toBe(true);
  });
});

describe("the total", () => {
  it("counts children above the child age as adults, like the database", () => {
    expect(offerPeople(request, 11)).toEqual({ adults: 3, children: 1 });
    expect(offerPeople(request, null)).toEqual({ adults: 2, children: 2 });
    expect(offerTotal(request, whole)).toBe(18_000);
    expect(offerTotal(request, { ...whole, children: "full" as Answers["children"] })).toBe(20_000);
  });

  it("is the group's price as it is, and unknown until the answers are there", () => {
    expect(offerTotal(request, { priceBasis: "group", groupPrice: 15_000 })).toBe(15_000);
    expect(offerTotal(request, { priceBasis: "group" })).toBeNull();
    expect(offerTotal(request, { ...whole, childPrice: undefined })).toBeNull();
  });
});

describe("the page of an offer", () => {
  const page = {
    en: compose(whole, options, "en", words.en),
    ar: compose(whole, options, "ar", words.ar),
  };

  it("is written for this group, in every place it goes to", () => {
    expect(page.en.people).toBe("For your group: 4 travelers");
    expect(page.en.running).toBeNull();
    expect(page.en.title).toBe("From Cairo: Karnak Temples and Philae Temple");
    expect(page.en.plan.map((step) => step.day)).toEqual(expect.arrayContaining([1, 2, 3]));
    for (const text of [...page.en.highlights, ...page.ar.highlights])
      expect(text).not.toMatch(/up to|حتى/);
  });

  it("carries the traveler's own words as typed, with what they cost", () => {
    for (const language of [page.en, page.ar]) {
      const line = language.notIncluded.find((item) => item.text === "Cook with a local family");
      expect(line?.price).toMatch(/400|٤٠٠/);
      expect(JSON.stringify(language)).not.toContain("See a wedding");
    }
  });

  it("gives the database the same prices and costs", () => {
    const fields = deriveFields(whole, options, page, words);
    expect(fields.price_per_person_piasters).toBe(500_000);
    expect(fields.child_price_per_person_piasters).toBe(300_000);
    expect(fields.extra_costs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ amount_piasters: 60_000, mandatory: true }),
        expect.objectContaining({ label: "Cook with a local family", mandatory: false }),
      ]),
    );
    const group = withoutUnasked({ ...whole, priceBasis: "group", groupPrice: 15_000 }, options);
    expect(deriveFields(group, options, page, words).price_per_person_piasters).toBeNull();
  });
});

it("the photo limits are the database's", () => {
  expect(platform.customTrips.offerPhotos).toEqual({ min: 3, max: 8, minWidth: 1280 });
});
