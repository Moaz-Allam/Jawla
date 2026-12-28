// The trip grader (spec 0031): 100 points over what a trip page must tell a traveler. It reads a
// finished English page plus its photos, never the agency's word for it. "source" names where each
// demand comes from: docs/research/2026-12-28-trip-page-competitors.md.

import type { StandardPage } from "@/lib/trips/standard/compose";
import { PHOTO_RULES } from "@/lib/trips/standard/lists";

export type GradedPhoto = {
  slot: string | null;
  width: number;
  height: number;
  /** Writing on the picture (an admin checks this before a photo is public). */
  text: boolean;
  people: boolean;
};
export type GradedPage = Omit<StandardPage, "photos"> & {
  emoji?: boolean;
  /** Said about the trip as a whole: they decide which checks apply. */
  overnight: boolean;
  hours: number | null;
  startsAndEnds: boolean;
  /** Each day: minutes the plan takes, and minutes the day has. */
  days: { used: number; available: number }[];
  minStops: number;
  groupMax: number | null;
  mapUrl: string | null;
  price: number | null;
  /** Paid extras said elsewhere (a flyer) that the page leaves out or shows without a price. */
  unpricedExtras?: string[];
  /** The two questions whose answer can be "nobody" and "nothing". */
  saysWhoShouldNotCome: boolean;
  saysWhatIsNotAllowed: boolean;
  photos: GradedPhoto[];
  slots: string[];
};

const words = (text: string) => String(text).trim().split(/\s+/).filter(Boolean).length;
const HYPE =
  /\b(best|amazing|unforgettable|incredible|adventurous spirit|magical experience|once in a lifetime|perfect)\b|!!|\+?\d{10,}/i;
const EMOJI = /\p{Extended_Pictographic}/u;
const VERBS =
  /^(See|Take|Visit|Make|Hike|Stop|Try|Watch|Sit|Join|Ride|Swim|Eat|Have|Go|Fly|Travel|Walk|Explore|Relax|Discover|Sail|Snorkel) /;

type Check = {
  id: string;
  part: string;
  points: number;
  label: string;
  source: string;
  passes: (p: GradedPage) => boolean;
  fix: string;
};

const check = (
  id: string,
  part: string,
  points: number,
  label: string,
  source: string,
  passes: Check["passes"],
  fix: string,
): Check => ({
  id,
  part,
  points,
  label,
  source,
  passes,
  fix,
});

export const CHECKS: readonly Check[] = [
  check(
    "title",
    "Title and summary",
    2,
    "Title says from where and which places",
    "GetYourGuide rule",
    (p) => /^From .+: .{8,}/.test(p.title ?? "") && p.title.length <= 120,
    "Pick the city and the stops; the title is written for you",
  ),
  check(
    "summary",
    "Title and summary",
    2,
    "One or two plain sentences that name the places",
    "GetYourGuide rule",
    (p) => {
      const n = (p.summary ?? "").length;
      return n >= 50 && n <= 260 && /trip from /.test(p.summary ?? "");
    },
    "Written from the plan",
  ),
  check(
    "plain",
    "Title and summary",
    2,
    "No emoji, hype, or phone numbers",
    "GetYourGuide rule",
    (p) => !p.emoji && !HYPE.test(allText(p)) && !EMOJI.test(allText(p)),
    "Remove free text",
  ),

  check(
    "times",
    "Key facts",
    3,
    "Duration with start and end time",
    "Klook, Trip.com, Tripadvisor",
    (p) => p.startsAndEnds && (p.overnight || (p.hours ?? 0) > 0),
    "What time do you leave, and when are travelers back?",
  ),
  check(
    "group",
    "Key facts",
    4,
    "Says it is a group trip, and the largest number of people",
    "Owner request; GetYourGuide rule",
    (p) => /group trip: up to \d+/i.test(p.people ?? "") && (p.groupMax ?? 0) > 0,
    "What is the largest number of travelers on one trip?",
  ),
  check(
    "runs",
    "Key facts",
    2,
    "How many people it needs to run, and what happens below that",
    "GetYourGuide rule",
    (p) => Boolean(p.running),
    "How many travelers do you need for the trip to run?",
  ),
  check(
    "languages",
    "Key facts",
    3,
    "Guide languages",
    "GetYourGuide, Tripadvisor, Klook",
    (p) => Boolean(p.languages),
    "Which languages does your guide speak?",
  ),
  check(
    "age",
    "Key facts",
    2,
    "Ages",
    "Tripadvisor, Klook",
    (p) => Boolean(p.ages),
    "What is the youngest age you take?",
  ),
  check(
    "effort",
    "Key facts",
    2,
    "How hard it is",
    "Tripadvisor (health notes)",
    (p) => Boolean(p.effort),
    "How hard is it?",
  ),

  check(
    "highlights",
    "Highlights",
    6,
    "3 to 5 highlights that start with a verb",
    "GetYourGuide rule; Klook, Trip.com",
    (p) =>
      p.highlights.length >= 3 &&
      p.highlights.length <= 5 &&
      new Set(p.highlights).size === p.highlights.length &&
      p.highlights.every((line) => VERBS.test(line) && words(line) >= 3),
    "Written from the plan",
  ),

  check(
    "stops",
    "The plan",
    3,
    "Every stop in order, with the start and the return",
    "All four sites",
    (p) =>
      stopsOf(p).length >= p.minStops &&
      /^Leave /.test(p.plan[0]?.title ?? "") &&
      /^Back in /.test(p.plan.at(-1)?.title ?? ""),
    "Where do you stop, in order?",
  ),
  check(
    "stop_time",
    "The plan",
    3,
    "How long each stop is",
    "All four sites",
    (p) => some(stopsOf(p), (s) => Boolean(s.duration)),
    "How long do you stay at each place?",
  ),
  check(
    "stop_what",
    "The plan",
    3,
    "What travelers do at each stop",
    "All four sites",
    (p) =>
      some(
        stopsOf(p),
        (s) => words(s.text) >= 5 && (/Here you /.test(s.text) || s.extras.length > 0),
      ),
    "What do travelers do there?",
  ),
  check(
    "stop_ticket",
    "The plan",
    2,
    "Whether each entry ticket is in the price",
    "Tripadvisor, Trip.com",
    (p) => some(stopsOf(p), (s) => Boolean(s.ticket)),
    "Is the entry ticket in the price?",
  ),
  check(
    "adds_up",
    "The plan",
    2,
    "Stops, the way between them, and driving fit inside each day",
    "Leal rule 2",
    (p) =>
      some(p.days, (day) => day.used <= day.available) &&
      p.days.some((day) => day.used > 0) &&
      some(stopsOf(p), (s) => Boolean(s.duration)),
    "Check the times",
  ),

  check(
    "in_count",
    "Included",
    3,
    "At least 3 things in the price",
    "All four sites",
    (p) => p.included.length >= 3,
    "What does the price cover?",
  ),
  check(
    "in_sentences",
    "Included",
    5,
    "Each one is a full phrase, never one word",
    "Owner request; GetYourGuide rule",
    (p) => some(p.included, (line) => words(line) >= 3),
    "Pick from the list; the phrase is written for you",
  ),
  check(
    "in_basics",
    "Included",
    3,
    "Says which transport, guide, and tickets",
    "All four sites",
    (p) =>
      (p.included.some((l) => /transport .+ by /i.test(l)) ||
        p.notIncluded.some((l) => /^Transport to /.test(l.text))) &&
      p.included.some((l) => /guide who speaks/i.test(l)) &&
      some(stopsOf(p), (s) => Boolean(s.ticket)),
    "What do you drive? Which languages?",
  ),

  check(
    "out_count",
    "Not included",
    3,
    "At least 2 things the price leaves out",
    "All four sites",
    (p) => p.notIncluded.length >= 2,
    "Which meals and drinks are not in the price?",
  ),
  check(
    "out_sentences",
    "Not included",
    3,
    "Each one is a full phrase, never one word",
    "Owner request; GetYourGuide rule",
    (p) => some(p.notIncluded, (line) => words(line.text) >= 3),
    "Pick from the list; the phrase is written for you",
  ),
  check(
    "extras_priced",
    "Not included",
    4,
    "Every paid extra has its price",
    "Leal rule 2",
    (p) =>
      extrasOf(p).every((item) => Boolean(item.price)) && (p.unpricedExtras ?? []).length === 0,
    "What does each extra cost?",
  ),
  check(
    "no_clash",
    "Not included",
    4,
    "Nothing contradicts the trip, like a bed on a day trip",
    "Leal rule 2",
    (p) =>
      p.overnight ||
      !p.included.some((l) => /accommodation|hotel room|\bnights?\b.*(tent|room)/i.test(l)),
    "Do travelers come back the same day?",
  ),

  check(
    "bring",
    "Before you go",
    5,
    "What to bring: at least 4 things, with ID",
    "Owner request; GetYourGuide rule",
    (p) =>
      p.bring.length >= 4 &&
      p.bring.some((l) => /ID card/.test(l)) &&
      some(p.bring, (l) => words(l) >= 1),
    "What should travelers bring?",
  ),
  check(
    "not_for",
    "Before you go",
    2,
    "Who should not come",
    "GetYourGuide, Tripadvisor, Trip.com",
    (p) => p.saysWhoShouldNotCome,
    "Who should not come?",
  ),
  check(
    "not_allowed",
    "Before you go",
    2,
    "What is not allowed",
    "GetYourGuide, Trip.com",
    (p) => p.saysWhatIsNotAllowed,
    "What is not allowed?",
  ),
  check(
    "know",
    "Before you go",
    2,
    "Good to know, with shopping stops said openly",
    "GetYourGuide, Klook, Trip.com; traveler complaints",
    (p) => p.know.some((l) => /shop/i.test(l)),
    "Do you stop at a shop that pays you?",
  ),

  check(
    "meet",
    "Meeting and return",
    2,
    "Meeting point with a map, or hotel pickup",
    "All four sites",
    (p) => /^Your hotel/.test(p.meeting ?? "") || Boolean(p.meeting && p.mapUrl),
    "Which meeting point?",
  ),
  check(
    "return",
    "Meeting and return",
    2,
    "Where the trip ends",
    "Klook, Tripadvisor, Trip.com",
    (p) => Boolean(p.returns),
    "Written from how travelers join you",
  ),
  check(
    "price",
    "Meeting and return",
    1,
    "Price per person",
    "All four sites",
    (p) => Boolean(p.price),
    "Price per adult?",
  ),

  check(
    "photo_count",
    "Photos",
    3,
    `At least ${PHOTO_RULES.min} photos`,
    "Viator (6), GetYourGuide (10)",
    (p) => p.photos.length >= PHOTO_RULES.min,
    "Fill the photo boxes",
  ),
  check(
    "photo_text",
    "Photos",
    5,
    "No text, flyers, or logos on any photo",
    "Owner request; GetYourGuide and Google rule",
    (p) => some(p.photos, (photo) => !photo.text),
    "Use plain photos from the trip",
  ),
  check(
    "photo_people",
    "Photos",
    4,
    `Travelers in at least ${PHOTO_RULES.withPeople}, the cover too`,
    "Owner request; GetYourGuide and Airbnb rule",
    (p) =>
      p.photos.filter((photo) => photo.people).length >= PHOTO_RULES.withPeople &&
      Boolean(p.photos.find((photo) => photo.slot === "cover")?.people),
    "Add photos of people on the trip",
  ),
  check(
    "photo_shape",
    "Photos",
    2,
    `Landscape and at least ${PHOTO_RULES.minWidth} pixels wide`,
    "GetYourGuide rule",
    (p) =>
      some(p.photos, (photo) => photo.width > photo.height && photo.width >= PHOTO_RULES.minWidth),
    "Turn or crop to landscape",
  ),
  check(
    "photo_slots",
    "Photos",
    4,
    "Every box filled: place, activity, guide, food, vehicle",
    "GetYourGuide and Airbnb shot lists",
    (p) =>
      p.slots.length > 0 && p.slots.every((slot) => p.photos.some((photo) => photo.slot === slot)),
    "Fill the photo boxes",
  ),
];

/** True when the list has items and all of them pass (an empty list never passes). */
function some<T>(list: T[], test: (item: T) => boolean): boolean {
  return list.length > 0 && list.every(test);
}

/** Every step between leaving and coming back. */
export function stopsOf(p: GradedPage) {
  return p.plan.filter((step) => !/^(Leave|Back in) /.test(step.title));
}

/** What a traveler pays on the day. */
function extrasOf(p: GradedPage) {
  return p.plan.flatMap((step) => step.extras);
}

function allText(p: GradedPage) {
  return [
    p.title,
    p.summary,
    ...p.highlights,
    ...p.plan.map((step) => `${step.title} ${step.text}`),
    ...p.included,
    ...p.notIncluded.map((line) => line.text),
    ...p.bring,
    ...p.know,
  ]
    .filter(Boolean)
    .join("\n");
}

export const TOTAL = CHECKS.reduce((sum, item) => sum + item.points, 0);

export function gradePage(page: GradedPage) {
  const results = CHECKS.map((item) => ({
    id: item.id,
    part: item.part,
    label: item.label,
    points: item.points,
    source: item.source,
    ok: Boolean(item.passes(page)),
    fix: item.fix,
  }));
  return { score: results.filter((r) => r.ok).reduce((sum, r) => sum + r.points, 0), results };
}
