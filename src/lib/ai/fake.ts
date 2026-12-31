import type { AiReply, AiRequest } from "./types";

// Answers in place of the model on local machines and in CI (spec 0038), so no test spends the free
// amount or sends anything out. It knows a few sentences: each one that is in the pasted text adds its
// answer. Some of its answers are wrong on purpose, for the cleaning rules to catch.

type Known = { request: string; words: string; answer: Record<string, unknown> };

const KNOWN: Known[] = [
  {
    request: "answers",
    words: "We leave Dahab at 8:00 AM",
    answer: {
      cities: { dahab: "We leave Dahab at 8:00 AM" },
      start: { q: "We leave Dahab at 8:00 AM", v: "08:00" },
    },
  },
  {
    request: "answers",
    words: "back by 5:00 PM",
    answer: { end: { q: "back by 5:00 PM", v: "17:00" } },
  },
  {
    request: "answers",
    words: "Up to 12 travelers",
    answer: { groupMax: { q: "Up to 12 travelers", v: 12 } },
  },
  {
    request: "answers",
    words: "Up to 10 travelers",
    answer: { groupMax: { q: "Up to 10 travelers", v: 10 } },
  },
  {
    request: "answers",
    words: "1,500 EGP per person",
    answer: { price: { q: "1,500 EGP per person", v: 1500 } },
  },
  {
    request: "answers",
    words: "المرشد يتحدث العربية والإنجليزية",
    answer: {
      languages: {
        ar: "المرشد يتحدث العربية والإنجليزية",
        en: "المرشد يتحدث العربية والإنجليزية",
        // Not in the text: refused.
        de: "Deutsch",
      },
    },
  },
  {
    request: "plan",
    words: "two hours at the Blue Hole",
    answer: {
      stops: {
        blue_hole: {
          q: "two hours at the Blue Hole",
          minutes: { q: "two hours at the Blue Hole", v: 120 },
          do: [
            { name: "Snorkeling", q: "Snorkeling is included", cost: "included" },
            {
              name: "Camel ride",
              q: "Camel ride is optional, 300 EGP",
              cost: "extra",
              optional: "yes",
              egp: 300,
            },
            // Not in the text: refused.
            { name: "Diving", q: "Diving 900 EGP", cost: "extra", egp: 900 },
          ],
        },
      },
    },
  },
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function merge(into: Record<string, unknown>, from: Record<string, unknown>) {
  for (const [key, value] of Object.entries(from)) {
    const before = into[key];
    if (isObject(before) && isObject(value)) merge(before, value);
    else into[key] = isObject(value) ? structuredClone(value) : value;
  }
}

export async function askFake(request: AiRequest): Promise<AiReply> {
  if (request.user.includes("the free amount is used up")) return { ok: false, reason: "used_up" };
  if (request.user.includes("the helper fails")) return { ok: false, reason: "failed" };
  const value: Record<string, unknown> = {};
  for (const { request: name, words, answer } of KNOWN) {
    if (name === request.name && request.user.includes(words)) merge(value, answer);
  }
  return { ok: true, value, neurons: 0 };
}
