import { plainDigits } from "@/lib/digits";
import type { PriceCurrency } from "@/lib/trips/standard/lists";
import { folded, minutesIn, plain } from "./text";

// A short answer typed into the chat (spec 0038 AC-4): "12", "5 PM", "yes". Our own code reads it, so it
// costs nothing. It must be the whole answer and mean one thing; anything else is not guessed.

type Range = { min: number; max: number };

/** Words that may stand around the number and change nothing. */
const UNITS =
  /(?<!\p{L})(?:egp|le|l\.e\.?|pounds?|travell?ers?|people|persons?|years?(?: old)?|nights?|max|up to|جنيه|جنيها|مصري|مسافر|مسافرين|مسافرا|شخص|اشخاص|فرد|افراد|سنه|سنين|سنوات|ليله|ليالي|عام|اعوام)(?!\p{L})/gu;

export function typedNumber(text: string, range: Range): number | null {
  const rest = folded(plainDigits(text)).replace(UNITS, " ").trim();
  if (!/^\d{1,7}$/.test(rest)) return null;
  const value = Number(rest);
  return value >= range.min && value <= range.max ? value : null;
}

/** "17:00", "5 PM", "٨ صباحًا". "5:00" alone could be either half of the day, so it is not read. */
export function typedTime(text: string): string | null {
  const match = /^(\d{1,2})(?:[:.](\d{2}))? ?(a\.?m\.?|p\.?m\.?|صباحا|الصبح|ص|مساء|م)?$/.exec(
    folded(plainDigits(text)).trim(),
  );
  if (!match) return null;
  const [, digits, minutes = "00", half] = match as unknown as [string, string, string?, string?];
  const hour = Number(digits);
  if (Number(minutes) > 59) return null;
  const clock = (value: number) => `${String(value).padStart(2, "0")}:${minutes}`;
  if (half) {
    if (hour < 1 || hour > 12) return null;
    return clock((hour % 12) + (/^[pم]/.test(half) ? 12 : 0));
  }
  if (match[2] === undefined || hour > 23) return null;
  return hour > 12 || (digits.length === 2 && hour < 10) ? clock(hour) : null;
}

/** What a length of time is made of. A pasted text that also names one is not an answer. */
const LENGTH =
  /(?<!\p{L})(?:hours?|hrs?|h|minutes?|mins?|m|an?|and|half|quarter|one|two|three|four|about|around|ساعه|ساعات|ساعتين|ساعتان|دقيقه|دقائق|دقايق|و|ونصف|ونص|نصف|نص|وربع|ربع|حوالي|تقريبا)(?!\p{L})|\d+(?:\.\d+)?/gu;

export function typedMinutes(text: string, range: Range): number | null {
  const said = plain(plainDigits(text));
  // "2-3 hours" is two lengths.
  if (said.replace(LENGTH, "").trim() !== "" || /\d \d/.test(said)) return null;
  const [first, second, ...more] = minutesIn(text) ?? [];
  if (first === undefined || more.length > 0) return null;
  let value = first;
  if (second !== undefined) {
    // "An hour and a half" is read as 60 and 90, "1 hour 30 minutes" as 90 and its 30 once more.
    if (second - first === 30 || second - first === 15) value = second;
    else if (first <= 60 || first % 60 !== second) return null;
  }
  return value >= range.min && value <= range.max ? value : null;
}

const YES = /^(?:yes|yeah|yep|y|نعم|ايوه|ايوا|اه|اجل)$/;
const NO = /^(?:no|nope|n|لا|لاء)$/;
const simple = (text: string) =>
  folded(text)
    .replace(/[.!؟?"“”«»]/g, "")
    .replace(/ +/g, " ")
    .trim();

/** One choice of a list, by its label, or by the word it starts with ("Yes, back the same day"). */
export function typedChoice(
  text: string,
  choices: readonly { value: string; label: string }[],
): string | null {
  const said = simple(text);
  if (!said) return null;
  const heads = choices.map(({ value, label }) => ({
    value,
    whole: simple(label),
    head: simple(label.split(/[,،:]/)[0]!),
  }));
  const only = (found: { value: string }[]) => (found.length === 1 ? found[0]!.value : null);
  return (
    only(heads.filter(({ whole }) => whole === said)) ??
    only(heads.filter(({ head }) => head === said)) ??
    (YES.test(said) ? only(heads.filter(({ head }) => YES.test(head))) : null) ??
    (NO.test(said) ? only(heads.filter(({ head }) => NO.test(head))) : null)
  );
}

/** Several choices: "English and Arabic". One unknown word and none of it is taken. */
export function typedChoices(
  text: string,
  choices: readonly { value: string; label: string }[],
): string[] | null {
  const one = typedChoice(text, choices);
  if (one !== null) return [one];
  const parts = text
    .split(/[,،\n]| and | & | و(?=\S)/i)
    .map((part) => part.trim())
    .filter(Boolean);
  const found = parts.map((part) => typedChoice(part, choices));
  return found.length > 0 && found.every((value) => value !== null)
    ? [...new Set(found as string[])]
    : null;
}

const DOLLARS = /\$|(?<!\p{L})(?:usd|us dollars?|dollars?)(?!\p{L})|دولار(?:ات)?/gu;
const EUROS = /€|(?<!\p{L})(?:eur|euros?)(?!\p{L})|يورو/gu;

/**
 * Spec 0039: an activity's price typed into the chat, in pounds unless it says dollars or euros:
 * "450", "60 USD", "$60", "50 يورو". A price that names both is not guessed.
 */
export function typedPrice(
  text: string,
  range: Range,
): { value: number; currency: PriceCurrency } | null {
  const words = folded(plainDigits(text));
  const dollars = words.match(DOLLARS) !== null;
  const euros = words.match(EUROS) !== null;
  if (dollars && euros) return null;
  const rest = words.replace(DOLLARS, " ").replace(EUROS, " ").replace(UNITS, " ").trim();
  if (!/^\d{1,7}$/.test(rest)) return null;
  const value = Number(rest);
  if (value < range.min || value > range.max) return null;
  return { value, currency: dollars ? "USD" : euros ? "EUR" : "EGP" };
}
