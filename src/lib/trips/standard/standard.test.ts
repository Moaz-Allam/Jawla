import { describe, expect, it } from "vitest";
import { randomForms } from "../../../../scripts/trip-grader/random-forms";
import exampleFile from "../../../../scripts/trip-grader/trips/example-complete.json";
import ar from "../../../../messages/trip-form.ar.json";
import en from "../../../../messages/trip-form.en.json";
import { type Answers, answersSchema, readAnswers } from "./answers";
import { compose } from "./compose";
import { deriveFields } from "./derive";
import { applyAnswer, toggled } from "./edit";
import { standardDates } from "./form-props";
import { holdsMany, PHOTO_BOXES, REJECT_REASONS, type TripOptions } from "./lists";
import { type FormMedia, isOutdated, photoState, photoSubject } from "./photos";
import optionsFixture from "./options.fixture.json";
import {
  askedQuestions,
  CHAPTERS,
  clashes,
  shownClashes,
  isComplete,
  neededBring,
  offered,
  openQuestions,
  stopGaps,
  photoBoxes,
  QUESTIONS,
  suggestedBring,
  withoutUnasked,
} from "./questions";
import { upgradeAnswers } from "./upgrade";
import { tripWords } from "./words";

// Spec 0031: the closed form's rules and the writer, over the lists the migration seeds.

const options = optionsFixture as TripOptions;
/** A request a custom trip offer answers (spec 0033), for the rules only an offer still has. */
const OFFER: NonNullable<TripOptions["offer"]> = {
  places: ["fayoum"],
  named: [],
  dates: ["2027-02-01"],
  adults: 2,
  childAges: [],
  wanted: [],
  own: [],
  locked: [],
};
const words = { en: await tripWords("en"), ar: await tripWords("ar") };
// Spec 0035: the example was written before; it opens as the form reads it now (one city in a list,
// no main place, no entry ticket question, each priced activity optional as it was).
const example: Answers = upgradeAnswers(answersSchema.parse(exampleFile.answers));
// Spec 0040: a public trip's plan has no places any more; an offer keeps them, so the rules of places
// are tested on the same trip as an offer.
const places: Answers = answersSchema.parse(exampleFile.answers);
const write = (answers: Answers) => ({
  en: compose(answers, options, "en", words.en),
  ar: compose(answers, options, "ar", words.ar),
});
const { forms } = randomForms(300, options, 7);
// Written once for every test that reads them: writing is what takes the time.
const written = forms.map((form) => ({ form, pages: write(form) }));

const leaves = (value: unknown, path = ""): [string, string][] =>
  typeof value === "string"
    ? [[path, value]]
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, item]) => leaves(item, path ? `${path}.${key}` : key))
      : [];

describe("the words", () => {
  it("say the same things in both languages", () => {
    expect(leaves(ar).map(([key]) => key)).toEqual(leaves(en).map(([key]) => key));
    for (const [key, text] of [...leaves(en), ...leaves(ar)]) expect(text.trim(), key).not.toBe("");
  });

  it("never promise that a trip is the best", () => {
    for (const [key, text] of leaves(en)) {
      expect(text, key).not.toMatch(/\b(best|amazing|unforgettable|perfect)\b/i);
    }
  });
});

describe("the form's words", () => {
  it("are there for every question, step, box, and refusal", () => {
    for (const messages of [en, ar]) {
      // Spec 0040: a public trip's plan of days has its own words.
      expect(Object.keys(messages.questions).sort()).toEqual(
        [...QUESTIONS.map((q) => q.id), "dayPlan"].sort(),
      );
      expect(Object.keys(messages.chapters)).toEqual([...CHAPTERS]);
      // Spec 0040: every day's photos share one box's words.
      expect(Object.keys(messages.boxes).sort()).toEqual(
        [...PHOTO_BOXES.filter((box) => !box.startsWith("day_")), "day"].sort(),
      );
      expect(Object.keys(messages.lists.reject).sort()).toEqual([...REJECT_REASONS].sort());
    }
  });

  it("never name the brand themselves", () => {
    for (const [key, text] of [...leaves(en), ...leaves(ar)]) expect(text, key).not.toMatch(/Leal/);
  });
});

describe("a live trip's dates", () => {
  it("leave at the form's time and stop at its largest group", () => {
    expect(standardDates(example)).toEqual({ time: example.start, maxSeats: example.groupMax });
    expect(standardDates(null)).toBeNull();
    expect(standardDates({ ...example, groupMax: undefined })).toBeNull();
  });
});

// Codes, not words: an add-on's key (spec 0034), on its line too (spec 0039), and its currencies.
const CODES =
  /^(addOns|notIncluded)\.\d+\.key$|^addOns\.\d+\.(currency|foreignCurrency)$|^meetingIn\.\d+\.(city|mapUrl)$/;

describe("the page", () => {
  it("reads as sentences in English", () => {
    const page = write(example).en;
    // Spec 0040: a plan of days has no places: the destination and its big moments lead the title.
    expect(page.title).toBe("From Cairo: Fayoum, Hiking, and Sandboarding");
    expect(page.summary).toBe(
      "Full day Fayoum trip from Cairo: Hiking, Sandboarding, and Sunset, with breakfast and dinner.",
    );
    expect(page.people).toBe("Small group trip: up to 15 travelers");
    expect(page.running).toBe(
      "Runs from 4 travelers. If fewer book, you get a full refund or another date, your choice.",
    );
    expect(page.plan[0]).toMatchObject({
      time: "08:00",
      title: "Leave Cairo",
      text: "Meet your guide at Go Bus station, Tahrir Square, then drive about 2 hours to Fayoum.",
    });
    // Spec 0040: each activity is a step of its own, in the plan's order.
    expect(page.plan[1]).toMatchObject({
      time: null,
      duration: null,
      title: "Guided walk",
      ticket: null,
    });
    expect(page.plan[3]).toMatchObject({
      title: "Make your own pottery",
      extras: [expect.objectContaining({ price: "EGP\u00a0150 per person, add it when you book" })],
    });
    expect(page.plan.at(-2)).toMatchObject({ title: "Horse riding", photosOfDay: 1 });
    expect(page.included).toContain("Return transport from Cairo by air conditioned minibus");
    expect(page.included).toContain("Sandboarding session at Fayoum, with sandboards");
    // Spec 0034: a public trip's priced activity is added and paid when booking.
    expect(page.notIncluded).toContainEqual({
      text: "Pottery making session at Fayoum, if you want it",
      price: "EGP\u00a0150 per person, add it when you book",
      addOn: true,
      // Spec 0039: the add-on it is, so the page can show a dollar price in pounds.
      key: "1:pottery",
    });
    expect(page.addOns).toContainEqual(
      expect.objectContaining({ text: "Pottery making session at Fayoum, if you want it" }),
    );
    // Spec 0040: no shop or drinks question any more.
    expect(page.know.join(" ")).not.toMatch(/shop/i);
    expect(page.bring[0]).toBe("Your ID card or passport (the original)");
  });

  it("keys every add-on as the database does, so checkout finds each one (spec 0034)", () => {
    // The same rule as private.trip_add_ons: the stop's place in answers.stops from 1, then the
    // activity's code or typed_<n>; only priced extras.
    const dbKeys = (answers: Answers) =>
      (answers.stops ?? []).flatMap((stop, index) => [
        ...stop.doing
          .filter((item) => item.cost === "extra" && item.egp !== undefined)
          .map((item) => `${index + 1}:${item.id}`),
        ...(stop.typed ?? []).flatMap((item, n) =>
          item.cost === "extra" && item.egp !== undefined ? [`${index + 1}:typed_${n + 1}`] : [],
        ),
      ]);
    const typed: Answers = structuredClone(example);
    typed.stops![0]!.typed = [
      { text: "Felucca ride", cost: "included" },
      { text: "Fishing trip", cost: "extra", egp: 200, foreignEgp: 400 },
    ];
    const checked = [
      ...written.map(({ form, pages }) => ({ form, pages })),
      { form: typed, pages: write(typed) },
    ];
    let priced = 0;
    for (const { form, pages } of checked) {
      const keys = (pages.en.addOns ?? []).map((addOn) => addOn.key).sort();
      expect(keys).toEqual(dbKeys(form).sort());
      expect((pages.ar.addOns ?? []).map((addOn) => addOn.key).sort()).toEqual(keys);
      priced += keys.length;
    }
    expect(priced).toBeGreaterThan(0);
    expect(write(typed).en.addOns).toContainEqual(
      expect.objectContaining({ key: "1:typed_2", egp: 200, foreignEgp: 400 }),
    );
  });

  it("reads as sentences in Arabic, with Western digits", () => {
    const page = write(example).ar;
    expect(page.title).toBe("من القاهرة: الفيوم والهايكنج والتزلج على الرمال");
    expect(page.people).toBe("رحلة لمجموعة صغيرة: حتى 15 مسافرًا");
    expect(page.included).toContain("النقل ذهابًا وعودة من القاهرة في ميني باص مكيف");
    expect(page.plan[1]!.duration).toBeNull();
    expect(JSON.stringify(page)).not.toMatch(/[٠-٩]/);
  });

  it("never leaves a gap, a key, or English words on an Arabic page", () => {
    // Every line of every page is checked; only what is wrong is reported (an assertion per line is slow).
    const wrong: { key: string; text: string; answers: Answers }[] = [];
    for (const { form, pages } of written) {
      const english = leaves(pages.en);
      const arabic = leaves(pages.ar);
      const report = ([key, text]: [string, string]) => wrong.push({ key, text, answers: form });
      [...english, ...arabic]
        // Spec 0034: an add-on's key is a code, not words.
        .filter(([key]) => !CODES.test(key))
        .filter(
          // Spec 0040: an activity the agency did not describe is its name alone.
          ([key, text]) =>
            (!/\S/.test(text) && !/^plan\.\d+\.text$/.test(key)) ||
            /[{}]|undefined|null|NaN|text\.|lists\./.test(text),
        )
        .forEach(report);
      // Spec 0034 and 0035: the agency's own words are on both pages as typed.
      const own = (form.stops ?? []).flatMap((stop) => [
        ...(stop.placeName ? [stop.placeName] : []),
        ...(stop.typed ?? []).flatMap((item) => [item.text, ...(item.about ? [item.about] : [])]),
      ]);
      if (form.stayOther) own.push(form.stayOther);
      const withoutOwn = (text: string) =>
        [...own]
          .sort((x, y) => y.length - x.length)
          .reduce((rest, word) => rest.split(word).join(""), text);
      arabic
        .filter(([key]) => !CODES.test(key))
        .filter(([, text]) => /[A-Za-z]{2,}/.test(withoutOwn(text).replace(/EGP|x4|4x4/g, "")))
        .forEach(report);
      if (new Set(pages.en.included).size !== pages.en.included.length) {
        report(["included", pages.en.included.join(" | ")]);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("draws what is there while the form is half done", () => {
    let half: Answers = {};
    for (const question of QUESTIONS) {
      expect(() => write(half)).not.toThrow();
      half = { ...half, [question.id]: example[question.id] };
    }
    expect(write({}).en.included).toEqual([]);
  });
});

describe("the older columns", () => {
  it("fit the database's own limits for every form", () => {
    for (const { form, pages } of written) {
      const fields = deriveFields(form, options, pages, words);
      expect(fields.title.length).toBeGreaterThan(0);
      expect(fields.title.length).toBeLessThanOrEqual(120);
      expect(fields.title_ar.length).toBeGreaterThan(0);
      expect(fields.title_ar.length).toBeLessThanOrEqual(120);
      expect(fields.summary!.length).toBeLessThanOrEqual(160);
      expect(fields.summary_ar!.length).toBeLessThanOrEqual(160);
      expect(fields.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(fields.slug.length).toBeLessThanOrEqual(56);
      expect(fields.pickup_area!.length).toBeLessThanOrEqual(120);
      expect(fields.itinerary.length).toBeLessThanOrEqual(30);
      expect(fields.extra_costs.length).toBeLessThanOrEqual(15);
      for (const step of fields.itinerary) {
        expect((step.details ?? "").length).toBeLessThanOrEqual(500);
      }
      for (const cost of fields.extra_costs) {
        expect(cost.label.length).toBeLessThanOrEqual(100);
        expect(cost.amount_piasters).toBeGreaterThanOrEqual(100);
      }
      if (form.length === "day") {
        expect(fields.duration_hours! % 0.5).toBe(0);
        expect(fields.incl_accommodation).toBeNull();
      } else {
        expect(fields.duration_days).toBe(form.nights! + 1);
      }
    }
  });

  it("say up front what a traveler must pay on the day (rule 2)", () => {
    // Spec 0035: only an offer still has an entry ticket paid at the gate.
    const stops = places.stops!.map((stop, index) =>
      index === 0
        ? { ...stop, ticket: "extra" as const, ticketEgp: 100 }
        : { ...stop, ticket: "free" as const },
    );
    const form = { ...places, stops };
    const offerOptions = { ...options, offer: OFFER };
    const fields = deriveFields(
      form,
      offerOptions,
      {
        en: compose(form, offerOptions, "en", words.en),
        ar: compose(form, offerOptions, "ar", words.ar),
      },
      words,
    );
    expect(fields.extra_costs[0]).toEqual({
      label: "Entry ticket for Tunis Village",
      label_ar: "تذكرة دخول قرية تونس",
      amount_piasters: 10000,
      mandatory: true,
      per: "person",
    });
    expect(fields.extra_costs.filter((cost) => cost.mandatory)).toHaveLength(1);
    expect(fields.incl_entry_tickets).toBe("not_included");
  });
});

describe("the closed form", () => {
  it("does not finish while any asked question is open", () => {
    // Spec 0034: planned dates are never required.
    for (const question of askedQuestions(example, options).filter((q) => q.id !== "dates")) {
      const rest = { ...example, [question.id]: undefined };
      expect(isComplete(rest, options), question.id).toBe(false);
    }
  });

  it("asks a follow up only when an answer needs it", () => {
    const ids = (answers: Answers) => askedQuestions(answers, options).map((item) => item.id);
    expect(ids({ length: "day" })).not.toContain("stay");
    expect(ids({ length: "overnight" })).toEqual(expect.arrayContaining(["nights", "stay"]));
    expect(ids({ join: "hotel" })).not.toContain("meetingPoint");
    expect(ids({ vehicle: "none" })).not.toContain("driveMinutes");
    expect(ids({ minAge: 18 })).not.toContain("children");
    expect(ids(example)).toContain("gear");
    expect(ids({ ...example, gear: "extra" })).toContain("gearPrices");
  });

  it("forgets answers nobody asks for any more", () => {
    const kept = withoutUnasked({ ...example, nights: 2, stay: "hotel3" }, options);
    expect(kept).not.toHaveProperty("nights");
    expect(kept).not.toHaveProperty("stay");
    expect(openQuestions(kept, options)).toEqual([]);
  });

  it("is the same form after it was cleaned once", () => {
    // Spec 0034: an old answer's way between stops drops out, and planned dates are never part of
    // the page; nothing else changes.
    const noTravel = (form: Answers): Answers => {
      const kept = structuredClone(form);
      delete kept.dates;
      // Spec 0039: nor how long it stays at each place.
      for (const stop of kept.stops ?? []) {
        delete stop.travel;
        delete stop.minutes;
      }
      return kept;
    };
    for (const form of forms) {
      expect(withoutUnasked(form, options)).toEqual(noTravel(form));
    }
    // Spec 0040: a day of the plan keeps its activities, and nothing a place had.
    const [day] = example.stops!;
    const messy: Answers = {
      ...example,
      gear: "included",
      gearPrices: [{ id: "sandboard", egp: 50 }],
      stops: [
        {
          ...day!,
          day: 2,
          travel: 30,
          ticketEgp: 40,
          minutes: 60,
          doing: [{ id: "waterfalls", cost: "included", egp: 9 }],
        },
      ],
      meals: [{ id: "lunch", cost: "extra", style: "village", at: "tunis_village", times: 2 }],
    };
    const clean = withoutUnasked(messy, options);
    expect(clean.gearPrices).toBeUndefined();
    expect(clean.stops).toEqual([
      { place: "day", doing: [{ id: "waterfalls", cost: "included" }] },
    ]);
    expect(clean.meals).toEqual([{ id: "lunch", cost: "extra" }]);
    expect(withoutUnasked(clean, options)).toEqual(clean);
  });

  it("asks what each activity costs, and no longer the way to a stop (spec 0034)", () => {
    const bare = { place: "magic_lake", doing: [{ id: "sandboard" }] };
    // Spec 0035: nor the entry ticket, which only an offer asks.
    // Spec 0039: nor how long it stays; it asks first whether travelers choose the activity.
    expect(stopGaps(bare, example)).toEqual(["optional", "cost"]);
    expect(stopGaps({ ...bare, travel: 30 }, example)).toEqual(["optional", "cost"]);
    expect(stopGaps(bare, example, { first: true })).toEqual(["minutes", "ticket", "cost"]);
  });

  it("asks of a priced activity whether it is optional and who pays what (spec 0035)", () => {
    const stop = (typed: NonNullable<Answers["stops"]>[number]["typed"]) => ({
      place: "other",
      placeName: "Philae Temple",
      minutes: 60,
      doing: [],
      typed,
    });
    expect(stopGaps(stop([{ text: "Sound and light show", cost: "extra" }]), example)).toEqual([
      "optional",
      "samePrice",
      "egp",
    ]);
    expect(
      stopGaps(
        stop([{ text: "Boat", cost: "extra", optional: "no", samePrice: "no", egp: 100 }]),
        example,
      ),
    ).toEqual(["foreignEgp"]);
    expect(
      stopGaps(
        stop([{ text: "Boat", cost: "extra", optional: "no", samePrice: "yes", egp: 100 }]),
        example,
      ),
    ).toEqual([]);
    expect(
      stopGaps({ ...stop([{ text: "Walk", cost: "included" }]), placeName: undefined }, example),
    ).toEqual(["placeName"]);
  });

  it("notices what a changed plan needs in the bag", () => {
    expect(neededBring(example, options)).toContain("cash");
    const swim = {
      destination: "dahab",
      stops: [{ place: "three_pools", doing: [{ id: "swim", cost: "included" as const }] }],
    };
    expect(neededBring(swim, options)).toContain("swimwear");
  });

  it("refuses answers that contradict each other", () => {
    const ids = (over: Answers) => clashes({ ...example, ...over }, options).map((item) => item.id);
    expect(clashes(example, options)).toEqual([]);
    // A stop just added is not a mistake yet; the same plan, finished without it, is.
    const [stop] = example.stops!;
    const shown = (stops: Answers["stops"]) =>
      shownClashes({ ...example, meals: [], stops }, options).map((item) => item.id);
    expect(shown([{ ...stop!, doing: [] }])).not.toContain("nothingInPrice");
    // Spec 0040: a plan of days has no places, so one activity in the price is enough.
    expect(shown([{ ...stop!, doing: [{ id: "photo_stop", cost: "included" }] }])).toEqual([]);
    // Spec 0039: on a public trip the drive alone fills the day.
    expect(ids({ driveMinutes: 361 })).toEqual(["timeTooLong"]);
    expect(ids({ groupMin: 20 })).toEqual(["groupMinAboveMax"]);
    expect(ids({ audience: ["families"], minAge: 18, children: undefined })).toContain(
      "familiesAdultsOnly",
    );
    expect(ids({ childPrice: 1500 })).toEqual(["childPriceNotLower"]);
    expect(ids({ childMaxAge: 5 })).toEqual(["childAgeBelowMinimum"]);
    // Spec 0035: one meeting point in each city the trip leaves from, and none elsewhere.
    expect(ids({ cities: ["giza"] })).toEqual(["meetingPointElsewhere"]);
    expect(ids({ cities: ["cairo", "luxor"] })).toEqual([]);
    expect(ids({ cities: ["cairo"], meetingPoints: ["gobus_tahrir", "gobus_tahrir"] })).toEqual([
      "meetingPointElsewhere",
    ]);
    expect(ids({ join: "hotel", vehicle: "none" })).toContain("hotelNeedsVehicle");

    expect(ids({ notSuitable: ["everyone", "heart"] })).toEqual(["standsAlone"]);
    const sunset = { id: "sunset", cost: "extra" as const, egp: 50 };
    expect(ids({ stops: [{ ...stop!, doing: [sunset] }] })).toContain("freeActivityPriced");
    // Spec 0040: an activity picked from the list is checked as one.
    const typed = { text: "Watch the sunset", ...sunset };
    expect(ids({ stops: [{ ...stop!, typed: [typed] }] })).toContain("freeActivityPriced");
    // An offer keeps its places, and the rules about them.
    const offer = { ...options, offer: OFFER };
    const onOffer = (over: Answers) =>
      clashes({ ...places, date: "2027-02-01", ...over }, offer).map((item) => item.id);
    const dinner = places.meals!.map((meal) =>
      meal.id === "dinner" ? { ...meal, at: "lake_qarun" } : meal,
    );
    expect(onOffer({ meals: dinner })).toContain("mealNotOnPlan");
    const one = [{ ...places.stops![3]!, doing: [{ id: "sunset", cost: "included" as const }] }];
    expect(onOffer({ stops: one })).toContain("oneStopNeedsTwoActivities");
    expect(onOffer({ stops: [...places.stops!, places.stops![0]!] })).toContain("placeTwice");
    expect(onOffer({ stops: [{ place: "three_pools", doing: [] }] })).toContain("placeElsewhere");
  });

  it("takes no free text and no unknown field", () => {
    expect(answersSchema.safeParse({ note: "Call 01000000000" }).success).toBe(false);
    expect(answersSchema.safeParse({ meetingPoint: "Call me on 0100" }).success).toBe(false);
    expect(answersSchema.safeParse({ bring: ["id", "id"] }).success).toBe(false);
    expect(readAnswers({ city: "cairo", effort: "extreme", nights: "2" })).toEqual({
      city: "cairo",
    });
    expect(readAnswers("text")).toEqual({});
  });

  it("proposes what to bring from the plan", () => {
    expect(suggestedBring(example, options)).toEqual(
      expect.arrayContaining(["id", "closed_shoes", "jacket", "cash"]),
    );
  });

  it("asks for the photo boxes the trip needs", () => {
    // Spec 0040: a cover, then the photos of each day of the plan.
    expect(photoBoxes(example)).toEqual(["cover", "day_1"]);
    expect(photoBoxes({ length: "overnight", nights: 2, stops: [] })).toEqual([
      "cover",
      "day_1",
      "day_2",
      "day_3",
    ]);
    // A plan of places, as an offer has, keeps its boxes.
    expect(photoBoxes(places)).toEqual([
      "cover",
      "place",
      "activity",
      "group",
      "second_place",
      "food",
      "vehicle",
    ]);
  });
});

describe("one place on two days", () => {
  const camp: Answers = {
    ...example,
    length: "overnight",
    nights: 1,
    stay: "camp_shared",
    stops: [
      {
        place: "magic_lake",
        day: 1,
        main: true,
        minutes: 120,
        ticket: "included",
        doing: [{ id: "sandboard", cost: "included" }],
      },
      {
        place: "magic_lake",
        day: 2,
        minutes: 60,
        ticket: "extra",
        ticketEgp: 100,
        doing: [{ id: "sandboard", cost: "extra", egp: 200 }],
      },
    ],
    meals: [],
  };

  it("never says that something is both in the price and paid", () => {
    const { en: page, ar: arabic } = write(camp);
    expect(page.included).toContainEqual(expect.stringMatching(/Magic Lake on day 1/));
    expect(page.included).not.toContainEqual(
      expect.stringMatching(/Sandboarding.*Magic Lake(,|$)/),
    );
    const paid = page.notIncluded.map((line) => line.text);
    expect(paid).toContainEqual(expect.stringMatching(/ticket.*Magic Lake on day 2/i));
    expect(paid).toContainEqual(expect.stringMatching(/Sandboarding.*Magic Lake on day 2/));
    expect(arabic.included.join()).toContain("في اليوم 1");
    const { extra_costs: costs } = deriveFields(camp, options, write(camp), words);
    // Spec 0034: the priced activity is bought online, so it is not a cost paid on site.
    expect(costs.map((cost) => cost.label)).toEqual(["Entry ticket for Magic Lake on day 2"]);
  });

  it("says a thing once when it is the same on both", () => {
    const same = {
      ...camp,
      stops: camp.stops!.map((stop) => ({ ...camp.stops![0]!, day: stop.day })),
    };
    const { included } = write(same).en;
    expect(new Set(included).size).toBe(included.length);
    expect(included.join()).not.toMatch(/on day/);
  });
});

describe("what an admin switched off", () => {
  const off: TripOptions = {
    ...options,
    // Spec 0040: a plan of days has activities from the list, and no places.
    activities: options.activities.map((item) =>
      item.code === "walk" ? { ...item, off: true } : item,
    ),
    meetingPoints: options.meetingPoints.map((item) =>
      item.code === "gobus_tahrir" ? { ...item, off: true } : item,
    ),
  };
  const ids = (list: TripOptions) => clashes(example, list).map((item) => item.id);

  it("stays only on the trip whose live page already has it", () => {
    expect(ids(off).sort()).toEqual(["optionOff", "pointOff"]);
    expect(ids(offered(off, null)).sort()).toEqual(["optionOff", "pointOff"]);
    expect(ids(offered(off, example))).toEqual([]);
  });
});

describe("a photo is approved for a plan", () => {
  const item = (slot: FormMedia["slot"], kind: FormMedia["kind"] = "photo"): FormMedia => ({
    id: "1",
    kind,
    slot,
    review: "approved",
    rejectReason: null,
    path: "x",
    posterPath: null,
    width: 1600,
    height: 1000,
    approvedFor: photoSubject(example, slot),
    onPage: true,
  });

  it("and falls out of its box when the plan loses what it shows", () => {
    // Spec 0040: a day's photos show that day; a trip with fewer days no longer has it.
    const twoDays: Answers = {
      ...example,
      length: "overnight",
      nights: 1,
      stops: [
        { ...example.stops![0]!, day: 1 },
        { ...example.stops![0]!, day: 2 },
      ],
    };
    const second = { ...item("day_2"), approvedFor: photoSubject(twoDays, "day_2") };
    expect(isOutdated(twoDays, second)).toBe(false);
    expect(isOutdated(example, second)).toBe(true);
    // The cover shows the destination; other activities do not make it wrong.
    const fewer = example.stops!.map((stop) => ({ ...stop, doing: stop.doing.slice(1) }));
    expect(isOutdated({ ...example, stops: fewer }, item("cover"))).toBe(false);
    expect(isOutdated({ ...example, stops: fewer }, item("day_1"))).toBe(false);
    expect(isOutdated({ ...example, destination: "dahab" }, item("cover"))).toBe(true);
    expect(isOutdated({ ...example, destination: "dahab" }, item(null, "video"))).toBe(true);
    // More to do does not make an honest photo wrong, and neither does a price.
    expect(isOutdated({ ...example, price: 999 }, item("day_1"))).toBe(false);
    // An offer's plan of places keeps its boxes (spec 0035).
    const placed = (slot: FormMedia["slot"]) => ({
      ...item(slot),
      approvedFor: photoSubject(places, slot),
    });
    const noWorkshop = places.stops!.map((stop) => ({
      ...stop,
      doing: stop.doing.filter((doing) => doing.id !== "workshop_visit"),
    }));
    expect(isOutdated(places, placed("activity"))).toBe(false);
    expect(isOutdated({ ...places, stops: noWorkshop }, placed("activity"))).toBe(true);
    expect(isOutdated({ ...places, vehicle: "car" }, placed("vehicle"))).toBe(true);
  });

  it("and a photo nobody checked against a plan fills no box", () => {
    expect(isOutdated(example, { ...item("cover"), approvedFor: [] })).toBe(true);
    expect(isOutdated(example, { ...item("cover"), review: "pending", approvedFor: [] })).toBe(
      false,
    );
    expect(isOutdated(example, { ...item(null), approvedFor: [] })).toBe(false);
  });
});

describe("changing one answer", () => {
  const change = applyAnswer;

  it("clears what lost its meaning", () => {
    // Spec 0040: a plan of days stays; an offer's places in another destination go.
    const moved = change(example, "destination", "dahab", options);
    expect(moved.stops).toEqual(example.stops);
    expect(change(places, "destination", "dahab", options).stops).toBeUndefined();
    expect(moved.meals!.every((meal) => meal.at === undefined)).toBe(true);
    expect(change(example, "cities", ["giza"], options).meetingPoints).toBeUndefined();
    expect(change(example, "cities", ["cairo", "luxor"], options).meetingPoints).toEqual([
      "gobus_tahrir",
    ]);
    // An offer's meal at a place that left the plan no longer says where.
    const offer = { ...options, offer: OFFER };
    const without = change(places, "stops", places.stops!.slice(0, 3), offer);
    expect(without.meals!.find((meal) => meal.id === "dinner")!.at).toBeUndefined();
    expect(without.meals!.find((meal) => meal.id === "breakfast")!.at).toBe("tunis_village");
  });

  it("keeps exactly one main place on an offer, and none on a public trip (spec 0035)", () => {
    const mains = (answers: Answers) =>
      answers.stops!.filter((stop) => stop.main).map((s) => s.place);
    const raw = answersSchema.parse(exampleFile.answers);
    expect(mains(raw)).toEqual(["magic_lake"]);
    expect(mains(example)).toEqual([]);
    expect(mains(change(raw, "stops", raw.stops!.slice(0, 3), options))).toEqual([]);
    const offerOptions = { ...options, offer: OFFER };
    expect(mains(change(raw, "stops", raw.stops!.slice(0, 3), offerOptions))).toEqual([
      "tunis_village",
    ]);
  });

  it("asks again for days and places when the length changes", () => {
    const longer = change({ ...example, nights: 1 }, "length", "overnight", options);
    expect(longer.meals!.some((meal) => meal.at)).toBe(false);
    const stops = longer.stops!.map((stop) => ({ ...stop, day: 1 }));
    expect(change({ ...longer, stops }, "length", "day", options).stops![0]).not.toHaveProperty(
      "day",
    );
  });

  it("asks for the way again when another stop comes before", () => {
    // An offer still has the way between its places.
    const offer = { ...options, offer: OFFER };
    const example = places;
    const change = (answers: Answers, id: "stops", value: Answers["stops"]) =>
      applyAnswer(answers, id, value, offer);
    const ways = (answers: Answers) => answers.stops!.map((stop) => stop.travel);
    const [one, two, three, four] = example.stops!;
    expect(ways(change(example, "stops", [one!, two!, three!, four!]))).toEqual(ways(example));
    // Two and three changed places: only the way from 'three' on is new for everyone after it.
    expect(ways(change(example, "stops", [one!, three!, two!, four!]))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(ways(change(example, "stops", [one!, two!, three!]))).toEqual(ways(example).slice(0, 3));
    expect(ways(change(example, "stops", [two!, three!]))).toEqual([undefined, three!.travel]);
  });

  it("lets an answer that means none stand alone", () => {
    expect(toggled("notSuitable", ["heart", "back"], "everyone")).toEqual(["everyone"]);
    expect(toggled("notSuitable", ["everyone"], "heart")).toEqual(["heart"]);
    expect(toggled("notSuitable", ["heart"], "heart")).toEqual([]);
  });
});

describe("the photos", () => {
  const photo = (
    slot: FormMedia["slot"],
    review: FormMedia["review"] = "approved",
    answers = example,
  ): FormMedia => ({
    id: `${slot}-${review}-${Math.random()}`,
    kind: "photo",
    slot,
    review,
    rejectReason: review === "rejected" ? "text" : null,
    path: "x",
    posterPath: null,
    width: 1600,
    height: 1000,
    approvedFor: review === "approved" && slot ? photoSubject(answers, slot) : [],
    onPage: false,
  });
  const boxes = photoBoxes(example);

  it("can go live only when every box is approved", () => {
    expect(photoState(example, [])).toMatchObject({ missing: boxes, count: 0, complete: false });
    // Spec 0040: the cover and at least one photo of the day, and 6 in all.
    const all = [photo("cover"), ...Array.from({ length: 5 }, () => photo("day_1"))];
    expect(photoState(example, all)).toEqual({
      missing: [],
      count: 6,
      complete: true,
      approved: true,
    });
    const waiting = [...all.slice(1), photo("cover", "pending")];
    expect(photoState(example, waiting)).toMatchObject({ complete: true, approved: false });
    const sentBack = [...all.slice(1), photo("cover", "rejected")];
    expect(photoState(example, sentBack)).toMatchObject({ missing: ["cover"], complete: false });
  });

  it("goes live with the approved photo while its replacement waits", () => {
    const all = [photo("cover"), ...Array.from({ length: 5 }, () => photo("day_1"))];
    expect(photoState(example, [...all, photo("cover", "pending")])).toMatchObject({
      count: 6,
      approved: true,
    });
  });

  it("counts every photo of a day, needs one on each day, and ignores photos from before the form", () => {
    const two: Answers = { ...example, length: "overnight", nights: 1, stops: [] };
    const some = [
      photo("cover", "approved", two),
      ...Array.from({ length: 5 }, () => photo("day_1", "approved", two)),
    ];
    expect(photoState(two, some)).toMatchObject({ missing: ["day_2"], count: 6, complete: false });
    expect(photoState(two, [...some, photo(null), photo(null)]).complete).toBe(false);
    expect(photoState(two, [...some, photo("day_2", "approved", two)]).approved).toBe(true);
  });
});

describe("the photo boxes of a plan of days", () => {
  it("lets a day and the extra box hold several photos, and every other box one", () => {
    // Spec 0040: a new photo of a day replaces none of that day's others.
    expect(["more", "day_1", "day_15"].every(holdsMany)).toBe(true);
    expect(["cover", "vehicle", "day_x", "day", null].some(holdsMany)).toBe(false);
  });
});
