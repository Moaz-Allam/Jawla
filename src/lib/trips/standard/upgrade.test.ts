import { describe, expect, it } from "vitest";
import exampleFile from "../../../../scripts/trip-grader/trips/example-complete.json";
import ar from "../../../../messages/trip-form.ar.json";
import en from "../../../../messages/trip-form.en.json";
import { type Answers, answersSchema } from "./answers";
import { compose } from "./compose";
import type { TripOptions } from "./lists";
import optionsFixture from "./options.fixture.json";
import { meetingFor } from "./page";
import { clashes, isComplete, withoutUnasked } from "./questions";
import { ENTRY_TICKET, upgradeAnswers } from "./upgrade";
import { wordsOver } from "./words";

// Spec 0035: drafts and trips written before open with the same meaning in today's questions.

const options = optionsFixture as TripOptions;
const words = { en: wordsOver(en, "en"), ar: wordsOver(ar, "ar") };
const raw: Answers = answersSchema.parse(exampleFile.answers);

describe("an older public trip", () => {
  it("leaves from its one city, as the first of a list, with its meeting point", () => {
    const next = upgradeAnswers(raw);
    expect(next.cities).toEqual([raw.city]);
    expect(next.meetingPoints).toEqual([raw.meetingPoint]);
    expect(next).not.toHaveProperty("city");
    expect(next).not.toHaveProperty("meetingPoint");
  });

  it("keeps its priced activities as choices, and says who pays what", () => {
    const pottery = upgradeAnswers(raw)
      .stops!.flatMap((stop) => stop.doing)
      .find((item) => item.cost === "extra")!;
    expect(pottery.optional).toBe("yes");
    expect(pottery.samePrice).toBe("yes");
    expect(pottery).not.toHaveProperty("foreignEgp");
  });

  it("leaves today's unanswered questions open (spec 0038)", () => {
    const typed = [
      { text: "Entry ticket", cost: "extra" as const },
      { text: "Camel ride", cost: "extra" as const, samePrice: "yes" as const, egp: 200 },
    ];
    const next = upgradeAnswers({ stops: [{ place: "blue_hole", doing: [], typed }] });
    expect(next.stops![0]!.typed).toEqual(typed);
  });

  it("turns an entry ticket paid at the gate into an activity every traveler has", () => {
    const stops = raw.stops!.map((stop, index) =>
      index === 0 ? { ...stop, ticket: "extra" as const, ticketEgp: 120 } : stop,
    );
    const next = upgradeAnswers({ ...raw, stops });
    expect(next.stops![0]!.typed).toContainEqual({
      text: ENTRY_TICKET,
      cost: "extra",
      optional: "no",
      samePrice: "yes",
      egp: 120,
    });
    expect(next.stops!.every((stop) => stop.ticket === undefined && stop.main === undefined)).toBe(
      true,
    );
  });

  it("is still finished, writes the same kind of page, and upgrading twice changes nothing", () => {
    const next = upgradeAnswers(raw);
    expect(upgradeAnswers(next)).toEqual(next);
    expect(isComplete(withoutUnasked(raw, options), options)).toBe(true);
    expect(clashes(next, options)).toEqual([]);
    expect(compose(next, options, "en", words.en).title).toMatch(/^From Cairo: /);
  });
});

describe("a trip in today's questions", () => {
  const base = upgradeAnswers(raw);

  it("leaves from several cities, each with its meeting point", () => {
    const answers: Answers = {
      ...base,
      cities: ["cairo", "giza"],
      meetingPoints: [
        "gobus_tahrir",
        ...options.meetingPoints
          .filter((p) => p.city === "giza")
          .map((p) => p.code)
          .slice(0, 1),
      ],
    };
    const page = compose(answers, options, "en", words.en);
    expect(page.title).toMatch(/^From Cairo or Giza: /);
    expect(page.from).toBe("Cairo or Giza");
    expect(page.meeting).toBe(
      "Go Bus station, Tahrir Square in Cairo or Giza Metro station in Giza",
    );
    expect(compose(answers, options, "ar", words.ar).from).toBe("القاهرة أو الجيزة");
    // A booking's email and page show its own city's meeting point.
    expect(meetingFor(page, "giza")).toBe("Giza Metro station");
    expect(meetingFor(page, null)).toBe(page.meeting);
    expect(page.meetingIn!.map((item) => item.city)).toEqual(["cairo", "giza"]);
  });

  it("names a place and a stay in the agency's own words, on both pages", () => {
    const answers: Answers = {
      ...base,
      length: "overnight",
      nights: 1,
      stay: "other",
      stayOther: "Nubian guest house",
      stops: [
        ...base.stops!.map((stop) => ({ ...stop, day: 1 })),
        {
          place: "other",
          placeName: "Philae Temple",
          day: 2,
          minutes: 60,
          doing: [],
          typed: [
            {
              text: "Sound and light show",
              about: "An hour of light on the temple.",
              cost: "included",
            },
            {
              text: "Entry ticket",
              cost: "extra",
              optional: "no",
              samePrice: "no",
              egp: 100,
              foreignEgp: 450,
            },
          ],
        },
      ],
    };
    for (const locale of ["en", "ar"] as const) {
      const page = compose(answers, options, locale, words[locale]);
      const step = page.plan.find((item) => item.title === "Philae Temple")!;
      expect(step.text).toContain("Sound and light show: An hour of light on the temple.");
      expect(page.included.join(" ")).toContain("Nubian guest house");
      const ticket = page.addOns!.find((item) => item.required)!;
      // Spec 0035: an entry ticket is named in the page's language.
      expect(ticket.text).toMatch(locale === "ar" ? /^تذكرة الدخول/ : /^Entry ticket/);
      expect(ticket).toMatchObject({ egp: 100, foreignEgp: 450, required: true });
    }
    expect(compose(answers, options, "en", words.en).notIncluded).toContainEqual(
      expect.objectContaining({
        text: "Entry ticket at Philae Temple, for every traveler",
        required: true,
        addOn: true,
      }),
    );
  });

  it("refuses list activities at a place the list does not have", () => {
    const answers: Answers = {
      ...base,
      stops: [
        {
          place: "other",
          placeName: "Somewhere",
          minutes: 60,
          doing: [{ id: "swim", cost: "included" }],
        },
      ],
    };
    expect(clashes(answers, options).map((item) => item.id)).toContain("activityElsewhere");
  });

  it("refuses a phone number, an email or a link in the agency's own words", () => {
    const stop = { place: "other", doing: [] };
    for (const text of ["Call 01001234567", "a@b.com", "www.example.com"]) {
      expect(answersSchema.safeParse({ stops: [{ ...stop, placeName: text }] }).success).toBe(
        false,
      );
      expect(answersSchema.safeParse({ stayOther: text }).success).toBe(false);
      expect(
        answersSchema.safeParse({ stops: [{ ...stop, typed: [{ text: "Walk", about: text }] }] })
          .success,
      ).toBe(false);
    }
  });
});
