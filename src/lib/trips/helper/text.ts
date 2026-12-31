import { contactRuleText, containsContact } from "@/lib/agencies/contact";
import type {
  DestinationOption,
  MeetingPointOption,
  PlaceOption,
} from "@/lib/trips/standard/lists";

// How the trip helper reads a pasted text (spec 0038): what is taken out before it goes to the AI, and
// how the AI's quotes are looked up in it afterwards.

const DIGIT = "[0-9\u0660-\u0669\u06F0-\u06F9]";
/** Where something was taken out. It holds no letter, so it can never pass as a quote. */
const GONE = "[…]";
// EMAIL and DOMAIN start only where a word starts, so a long run without spaces is read once and not
// once for each of its letters (security review 0038).
const EMAIL = /(?<![^\s@<>()،,;:])[^\s@<>()،,;:]+@[^\s@<>()،,;]+/g;
const LINK = /(?:https?:\/\/|www\.)\S+/gi;
const DOMAIN =
  /(?<![\p{L}\p{N}.-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|net|org|info|biz|eg|ae|sa|me|ly|ee|tv|ai|bio|link|site|online|world|travel|tours|agency|app|io|co)\b(?:\/\S*)?/giu;
const HANDLE = /(^|[^\p{L}\p{N}_.])@[\p{L}\p{N}_.]{2,}/gu;
/** "insta: nile_tours" */
const ACCOUNT =
  /(?:insta(?:gram)?|facebook|\bfb|telegram|tiktok|snapchat|انستا(?:جرام|غرام)?|فيسبوك|فيس بوك|تليجرام|تيك توك) ?[:=] ?[^\s,،;]+/giu;
const PHONE = new RegExp(
  `\\+?\\(?${DIGIT}(?:[^\\S\\n]?[.()/\\u2010-\\u2015-]?[^\\S\\n]?${DIGIT}){8,}`,
  "g",
);
/** Between the groups of a number that starts like one: also a comma, or a new line. */
const APART = "[\\s,،.()/\\u2010-\\u2015-]{0,3}";
/** An Egyptian mobile, or a number with its country code. */
const PHONE_APART = new RegExp(
  `(?<!${DIGIT})(?:[0\u0660\u06F0]${APART}[1\u0661\u06F1]${APART}[0125\u0660-\u0662\u0665\u06F0-\u06F2\u06F5](?:${APART}${DIGIT}){8}|\\+${DIGIT}(?:${APART}${DIGIT}){8,})`,
  "g",
);
/** A short number is a phone number only beside a word that says so. */
const LANDLINE = new RegExp(
  `(?<!\\p{L})(tel(?:ephone)?|phone|call|whats ?app|mobile|تليفون|تلفون|هاتف|موبايل|واتس(?:اب)?|اتصل(?:وا)?(?: ب)?)[ :.]{0,3}${DIGIT}(?:[ -]?${DIGIT}){4,}`,
  "giu",
);

/**
 * Phone numbers, emails, links, and handles never leave our server. A line that still looks like it
 * holds one by the rule for public text (rule 3) goes as a whole.
 */
export function withoutContacts(text: string): string {
  return contactRuleText(text)
    .replace(/<{2,}|>{2,}/g, " ")
    .replace(EMAIL, GONE)
    .replace(LINK, GONE)
    .replace(DOMAIN, GONE)
    .replace(HANDLE, `$1${GONE}`)
    .replace(ACCOUNT, GONE)
    .replace(PHONE_APART, GONE)
    .replace(PHONE, GONE)
    .replace(LANDLINE, `$1 ${GONE}`)
    .split("\n")
    .map((line) => (containsContact(line) ? GONE : line))
    .join("\n");
}

/** Lower case, one digit script, no thousands separators; punctuation stays. */
export function folded(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[\u064B-\u0652\u0640\u200B-\u200F\uFE0F]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/(\d)[,\u066C](?=\d{3}(?!\d))/g, "$1")
    .replace(/(\d)\u066B(?=\d)/g, "$1.");
}

/** Two texts are the same words when they are equal after this. A dot stays only inside a number. */
export function plain(text: string): string {
  return folded(text)
    .replace(/[^\p{L}\p{N}$€.]+/gu, " ")
    .replace(/\.(?!\d)|(?<!\d)\./g, " ")
    .replace(/ +/g, " ")
    .trim();
}

export type Source = { text: string; folded: string; plain: string };
export const sourceOf = (text: string): Source => ({
  text,
  folded: folded(text),
  plain: plain(text),
});

/** Arabic writes "and", "to", "with" onto the next word: "والإنجليزية" holds "الإنجليزية". */
const JOINED = ["", "و", "ف", "ب", "ل", "ك", "وب", "ول", "وك"];

/** Where the quote's words stand in the text, whole and in this order; -1 when they do not. */
function placeIn(quote: string, source: Source): number {
  const words = plain(quote);
  if (!/[\p{L}\p{N}]/u.test(words)) return -1;
  const text = ` ${source.plain} `;
  if (!/^[\u0600-\u06FF]{3}/.test(words)) return text.indexOf(` ${words} `);
  for (const letters of JOINED) {
    const at = text.indexOf(` ${letters}${words} `);
    if (at >= 0) return at + letters.length;
  }
  // "ل" before "ال" is written "لل": "للأطفال" holds "الأطفال".
  return words.startsWith("ال") ? text.indexOf(` لل${words.slice(2)} `) : -1;
}

/** The quote's words stand in the text, whole and in this order. */
export const isQuoted = (quote: string, source: Source): boolean => placeIn(quote, source) >= 0;

/** Where the quote stands, to keep the text's own order; after everything when it does not. */
export function positionOf(quote: string, source: Source): number {
  const at = placeIn(quote, source);
  return at < 0 ? source.plain.length : at;
}

const COUNTS: Record<number, RegExp> = {
  1: /\bone\b|\ba night\b|\ban? hour\b|ليله واحد|واحد|ليله/,
  2: /\btwo\b|ليلتين|ليلتان|اتنين|اثنين|شخصين|فردين|ساعتين/,
  3: /\bthree\b|ثلاث|تلات/,
  4: /\bfour\b|اربع/,
  5: /\bfive\b|خمس/,
  6: /\bsix\b|\bست(?:ه)?\b|سته/,
  7: /\bseven\b|سبع/,
  8: /\beight\b|ثماني|تماني/,
  9: /\bnine\b|تسع/,
  10: /\bten\b|عشره|عشر/,
};

/** The number itself is written in these words, in digits or (up to ten) in letters. */
export function holdsNumber(quote: string, value: number): boolean {
  const words = plain(quote);
  if (new RegExp(`(?<![\\d.])${value}(?![\\d.])`).test(words)) return true;
  return !/\d/.test(words) && (COUNTS[value]?.test(words) ?? false);
}

const HOUR = String.raw`(?:hours?|hrs?|h|ساعات|ساعه)`;
const MINUTE = String.raw`(?:minutes?|mins?|m|دقائق|دقيقه|دقايق)`;
const NUMBER_WORDS: [RegExp, string][] = [
  [/\b(?:an|one|a)(?= (?:hour|hr))/g, "1"],
  [/\btwo\b/g, "2"],
  [/\bthree\b/g, "3"],
  [/\bfour\b/g, "4"],
  [/\bfive\b/g, "5"],
  [/\bsix\b/g, "6"],
  [/\bthirty\b/g, "30"],
  [/ساعتين|ساعتان/g, "2 ساعه"],
  [/(?:ثلاث|تلات)ه?(?= ساعات)/g, "3"],
  [/اربعه?(?= ساعات)/g, "4"],
  [/خمسه?(?= ساعات)/g, "5"],
];

/** Every length of time the words can mean, in minutes; null when they do not speak of time at all. */
export function minutesIn(quote: string): number[] | null {
  let words = plain(quote);
  for (const [pattern, digits] of NUMBER_WORDS) words = words.replace(pattern, digits);
  if (!new RegExp(`(?<!\\p{L})(?:${HOUR}|${MINUTE})(?!\\p{L})`, "u").test(words)) return null;
  const found = new Set<number>();
  const half = /and a half|ونص|ونصف|و نصف|و نص/;
  const quarter = /and a quarter|وربع|و ربع/;
  if (/half an? hour|half hour|(?:^| )(?:نصف|نص) ساعه/.test(words)) found.add(30);
  if (/(?:^| )ربع ساعه|quarter of an hour/.test(words)) found.add(15);
  if (/(?:^| )ساعه(?! \d)/.test(words) && !new RegExp(`\\d ?ساعه`).test(words)) {
    found.add(half.test(words) ? 90 : quarter.test(words) ? 75 : 60);
  }
  for (const match of words.matchAll(
    new RegExp(
      `(\\d+(?:\\.\\d+)?) ?${HOUR}(?![\\p{L}])(?: (?:and |و ?)?(\\d{1,2}) ?${MINUTE}(?![\\p{L}]))?`,
      "gu",
    ),
  )) {
    const hours = Number(match[1]) * 60;
    found.add(Math.round(hours + Number(match[2] ?? 0)));
    if (half.test(words)) found.add(hours + 30);
    if (quarter.test(words)) found.add(hours + 15);
  }
  for (const match of words.matchAll(new RegExp(`(\\d+) ?${MINUTE}(?![\\p{L}])`, "gu"))) {
    found.add(Number(match[1]));
  }
  return [...found];
}

/** Hours in words, 1 to 12, after `folded`. */
const HOURS = [
  /\bone\b|الواحده/,
  /\btwo\b|الثانيه(?! عشر)|الساعه (?:اتنين|اثنين)/,
  /\bthree\b|الثالثه|الساعه (?:ثلاث|تلات)/,
  /\bfour\b|الرابعه|الساعه اربع/,
  /\bfive\b|الخامسه|الساعه خمس/,
  /\bsix\b|السادسه|الساعه ست/,
  /\bseven\b|السابعه|الساعه سبع/,
  /\beight\b|الثامنه|الساعه (?:ثماني|تماني)/,
  /\bnine\b|التاسعه|الساعه تسع/,
  /\bten\b|العاشره|الساعه عشر/,
  /\beleven\b|الحاديه عشر|الساعه (?:حداشر|احدي عشر)/,
  /\btwelve\b|الثانيه عشر|الساعه (?:اتناشر|اثني عشر|اثنا عشر)/,
];

/** The words name this hour, and not the other half of the day. */
export function holdsTime(quote: string, clock: string): boolean {
  const words = folded(quote);
  const [hour, minute] = clock.split(":").map(Number) as [number, number];
  const times = [...words.matchAll(/(?<!\d)(\d{1,2})(?:[:.](\d{2}))?(?!\d)/g)];
  if (times.length > 0) {
    const same = times.some(
      ([, h, m]) => Number(h) % 12 === hour % 12 && Number(m ?? 0) === minute,
    );
    // "Half past eight" beside a digit is rare: without the same digits the agency is asked.
    if (!same) return false;
  } else {
    const named = HOURS[(hour + 11) % 12]!.test(words);
    const half = /half past|النصف|ونص(?!\p{L})/u.test(words);
    if (!named || minute !== (half ? 30 : 0) || /quarter|ربع|ثلث/.test(words)) return false;
  }
  const morning = /\d ?a\.?m\b|صباح|الصبح|فجر/.test(words);
  const later = /\d ?p\.?m\b|مساء|عصر|العصر|المغرب/.test(words);
  if (later && !morning) return hour >= 12;
  if (morning && !later) return hour < 12;
  return true;
}

/** Words that many places share, so they do not name one. */
const SHARED = new Set(
  (
    "the and of temple temples island lake lakes valley village desert spring springs museum marina " +
    "house old town city great sand sea bank bay beach reef mount mountain blue three ras abu wadi sharm " +
    "main entrance station railway square gate center centre bus road " +
    "معبد معابد جزيره بحيره بحيرات وادي قريه القريه صحراء الصحراء الشرقيه عين متحف بيت مدينه شاطي البر قلعه جبل بحر " +
    "الرمال البلو الثري راس ابو شرم شعاب منطقه محطه قطار ميدان المدخل الرييسي الرئيسي وسط مارينا الوادي دير"
  ).split(" "),
);

type Named = { label: string; labelAr: string };

/**
 * The words name this place. A part of its own name is enough ("Hatshepsut"); a name made only of
 * words that other places share needs its first two words together ("Luxor Temple").
 */
export function namesPlace(
  place: Named,
  words: string,
  destinations: readonly DestinationOption[] = [],
): boolean {
  const said = ` ${plain(words)} `;
  const towns = new Set(
    destinations.flatMap((item) => plain(`${item.name} ${item.nameAr ?? ""}`).split(" ")),
  );
  return [place.label, place.labelAr].some((label) => {
    const parts = plain(label).split(" ");
    const own = parts.filter((word) => word.length > 2 && !SHARED.has(word) && !towns.has(word));
    if (own.length === 0) return said.includes(` ${parts.slice(0, 2).join(" ")} `);
    return own.some((word) =>
      // Arabic joins short words to the next one ("والكرنك"), so its words match anywhere.
      /[\u0600-\u06FF]/.test(word)
        ? said.includes(word.replace(/^ال(?=.{3})/, ""))
        : said.includes(` ${word}`),
    );
  });
}

export const isPlaceOf =
  (destination: string | undefined) =>
  (place: PlaceOption): boolean =>
    place.destination === destination && !place.off;
export const isOpenPoint = (point: MeetingPointOption): boolean => !point.off;
