import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Answers, answersSchema } from "@/lib/trips/standard/answers";
import type { TripOptions } from "@/lib/trips/standard/lists";
import optionsFixture from "@/lib/trips/standard/options.fixture.json";
import { isComplete } from "@/lib/trips/standard/questions";
import { upgradeAnswers } from "@/lib/trips/standard/upgrade";
import { tripWords } from "@/lib/trips/standard/words";
import { CHECKS, type GradedPage, type GradedPhoto, gradePage, stopsOf, TOTAL } from "./grade";
import { gradedPage } from "./graded-page";
import { goodPhotos, randomForms } from "./random-forms";

// Spec 0031 AC-1: the grader must be hard to please. A finished form scores 100 whatever is picked,
// and breaking any one thing on its page costs exactly the points of that check.

const options = optionsFixture as TripOptions;
const words = await tripWords("en");
type Trip = { name: string; answers: Answers; photos: GradedPhoto[]; page: GradedPage };
const trip = (name: string): Trip => {
  const file = JSON.parse(
    readFileSync(new URL(`./trips/${name}.json`, import.meta.url), "utf8"),
  ) as Trip;
  // Spec 0035: the trips on file were written before; they open as the form reads them now.
  // Spec 0040: the finished one's photos are in today's boxes, the cover and the plan's days.
  const answers = upgradeAnswers(answersSchema.parse(file.answers ?? {}));
  if (name !== "example-complete") return { ...file, answers };
  const photos = goodPhotos(answers);
  while (photos.length < 10) photos.push({ ...photos.at(-1)!, slot: "day_1" });
  return { ...file, answers, photos };
};
const example = trip("example-complete");
const page = () => structuredClone(gradedPage(example.answers, example.photos, options, words));

const BREAK: Record<string, (p: GradedPage) => void> = {
  title: (p) => (p.title = "Magiclake dayuse"),
  summary: (p) => (p.summary = null),
  plain: (p) => (p.bring[0] = "Your ID card and your adventurous spirit"),
  times: (p) => (p.startsAndEnds = false),
  group: (p) => (p.people = null),
  runs: (p) => (p.running = null),
  languages: (p) => (p.languages = null),
  age: (p) => (p.ages = null),
  effort: (p) => (p.effort = null),
  highlights: (p) => (p.highlights[1] = p.highlights[0]!),
  stops: (p) => p.plan.pop(),
  stop_what: (p) => (stopsOf(p)[1]!.title = ""),
  adds_up: (p) => (p.days[0]!.used = 900),
  in_count: (p) => (p.included = p.included.slice(0, 2)),
  in_sentences: (p) => p.included.push("Meals"),
  in_basics: (p) => (p.included = p.included.filter((l) => !l.startsWith("Return transport"))),
  out_count: (p) => (p.notIncluded = []),
  out_sentences: (p) => p.notIncluded.push({ text: "Drinks", price: null }),
  extras_priced: (p) =>
    (stopsOf(p).find((step) => step.extras.length > 0)!.extras[0]!.price = null),
  no_clash: (p) => p.included.push("Accommodation in a hotel room"),
  bring: (p) => p.bring.shift(),
  not_for: (p) => (p.saysWhoShouldNotCome = false),
  not_allowed: (p) => (p.saysWhatIsNotAllowed = false),
  meet: (p) => (p.mapUrl = null),
  return: (p) => (p.returns = null),
  price: (p) => (p.price = null),
  photo_count: (p) => (p.photos = p.photos.slice(0, 5)),
  photo_text: (p) => (p.photos[7]!.text = true),
  photo_people: (p) => (p.photos[0]!.people = false),
  photo_shape: (p) => (p.photos[1]!.height = 4000),
  photo_slots: (p) => {
    for (const photo of p.photos) if (photo.slot === "day_1") photo.slot = null;
  },
};

describe("trip grader", () => {
  it("is out of 100 and gives a finished trip all of it", () => {
    expect(TOTAL).toBe(100);
    expect(isComplete(example.answers, options)).toBe(true);
    const { score, results } = gradePage(page());
    expect(results.filter((r) => !r.ok).map((r) => r.label)).toEqual([]);
    expect(score).toBe(100);
  });

  it("has a break for every check", () => {
    expect(Object.keys(BREAK).sort()).toEqual(CHECKS.map((c) => c.id).sort());
  });

  it.each(Object.keys(BREAK))("notices when %s is broken", (id) => {
    const broken = page();
    BREAK[id]!(broken);
    const result = gradePage(broken);
    expect(result.results.find((r) => r.id === id)!.ok).toBe(false);
    expect(result.score).toBeLessThan(100);
  });

  it("scores the live page and the flyer facts as they are", () => {
    expect(gradePage(trip("magic-lake-live").page).score).toBeLessThan(10);
    const flyers = trip("magic-lake-from-flyers");
    const { score } = gradePage(gradedPage(flyers.answers, flyers.photos, options, words));
    expect(score).toBeGreaterThan(40);
    expect(score).toBeLessThan(60);
    expect(isComplete(flyers.answers, options)).toBe(false);
  });

  // 400 pages are written here, which a busy machine takes more than the usual 5 seconds for.
  it("gives 100 to every form that may go live", { timeout: 30_000 }, () => {
    const { forms } = randomForms(400, options);
    for (const form of forms) {
      const { results } = gradePage(gradedPage(form, goodPhotos(form), options, words));
      expect(
        results.filter((r) => !r.ok).map((r) => r.label),
        JSON.stringify(form),
      ).toEqual([]);
    }
  });
});
