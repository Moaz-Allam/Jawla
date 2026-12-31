import { containsContact } from "@/lib/agencies/contact";
import {
  type AnswerId,
  type Answers,
  answersSchema,
  type Meal,
  placeKey,
  type Stop,
  type Typed,
  typedKey,
  typedText,
} from "@/lib/trips/standard/answers";
import {
  BRING_ALWAYS,
  LIMITS,
  MEAL_STYLES,
  MEALS,
  ON_THE_ROAD,
  OTHER,
  type TripOptions,
} from "@/lib/trips/standard/lists";
import { type Field, fieldsFor } from "./ask";
import { meansCode, meansNumber, type Said } from "./means";
import {
  folded,
  holdsNumber,
  holdsTime,
  isPlaceOf,
  isQuoted,
  minutesIn,
  namesPlace,
  plain,
  positionOf,
  type Source,
  sourceOf,
} from "./text";
import type { Proposal, Reading } from "./types";

// Our code decides, not the AI (spec 0038 AC-10): an answer is proposed only when its code is in the
// form's lists, its words stand in the pasted text, and those words can mean it. Everything else is
// dropped, and the chat asks. The AI's reply is untrusted: any shape may arrive here.

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const entries = (value: unknown) => (isObject(value) ? Object.entries(value) : []);
const wordsOf = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 200) : "");
const wholeIn = (value: unknown, range: { min: number; max: number }): value is number =>
  Number.isInteger(value) && (value as number) >= range.min && (value as number) <= range.max;

// These read text after `plain` or `folded`: lower case, one form of each Arabic letter.
const FOREIGN =
  "(?:(?:us ?)?[$€£]|(?<!\\p{L})(?:(?:us |american )?dollars?|usd|eur|gbp|aed|sar|kwd|qar|bhd|omr|jod|rub|chf|cad|aud|euros?|pounds? sterling|(?:british )pounds?|dinars?|dirhams?|riyals?|rubles?|roubles?)(?!\\p{L})|دولار|يورو|ريال|درهم|دينار|روبل|استرليني)";
const FOREIGN_MONEY = new RegExp(FOREIGN, "u");
const POUNDS = "(?:egp|egyptian pounds?|l ?e|جنيه|جنيها|ج م)";
const RANGE = /\d{2,7} ?(?:-|–|—|\bto\b|الي) ?\d{2,7}/;
const WHOLE_GROUP =
  /(?:per|for the|a) (?:whole )?(?:car|group|couple|boat|vehicle|family|bus)\b|للمجموعه|للعربيه|للسياره|للمركب|للاسره|للعائله/;
const INCLUDED =
  /includ|on us|with us|\bfree\b|شامل|مشمول|علينا|داخل في السعر|ضمن السعر|مجانا|مجاني|ببلاش/;
const NOT_INCLUDED =
  /not includ|exclud|excluding|extra|on you|غير شامل|غير مشمول|مش شامل|لا يشمل|مش داخل|علي حساب/;
const CHOICE = /optional|if you (?:want|like|wish)|اختيار|لمن يرغب|حسب الرغبه|لو حابب/;
const MUST = /required|mandatory|obligatory|\bmust\b|compulsory|اجباري|الزامي|ضروري|لازم/;
/** Not "Egyptian pounds". */
const NATIONALITY =
  /egyptian(?! pound)|foreign|non resident|expat|tourists? pay|(?<!جنيها? (?:ال)?)مصري|اجنبي|اجانب/;
/** What costs money on a trip besides the trip. */
const OTHER_COST =
  /deposit|ticket|entry|entrance|\bfees?\b|rent|optional|extra|supplement|surcharge|\btips?\b|عربون|مقدم|تذكر|تذاكر|رسوم|ايجار|تاجير|اختياري|اضافي|زياده|بقشيش/;
const TRIP_PRICE =
  /price|cost|per person|\bpp\b|\beach\b|adult|person|trip|tour|child|kid|سعر|تكلف|للفرد|الفرد|للشخص|الشخص|بالغ|كبار|الرحله|طفل|اطفال/;
/** Said of a place the trip leaves out. */
const LEFT_OUT =
  /(?:not|never|don t|won t|without|no|skip|except) (?:\S+ ){0,2}$|(?:not|never|don t|won t|without) (?:visit|stop|go|includ)|(?<!\p{L})(?:لا|لن|مش|بدون|دون|من غير|ما عدا|ماعدا|باستثناء) (?:\S+ ){0,2}$/u;
const CHILD = /child|kid|under|below|طفل|اطفال|عيال|اولاد|ولاد|صغير|تحت|اقل من/;
/** "Under 12" ends at 11. */
const UNDER = /\bunder\b|\bbelow\b|تحت|اقل من|دون/;
const NIGHTS = /night|ليله|ليالي|ليلتين|ليلتان|مبيت|تاني يوم|اليوم التالي|next day/;
const ON_THE_WAY = /on the (?:way|road)|on the bus|في الطريق|في السكه/;
/** An amount right beside "price" or "per person". A child price has its own words. */
const PERSON_PRICE =
  /(?:price|السعر|سعر الفرد|سعر البالغ) (?:is |to |هو )?(\d{2,7})(?! \S+ (?:للطفل|لل?اطفال))|(\d{2,7}) (?:egp|le|l e|جنيه|جنيها) (?:per person|pp|per adult|للفرد|للبالغ|للشخص)|(\d{2,7}) (?:per person|pp|للفرد)/g;

const CITY_WORDS: Record<string, RegExp> = {
  cairo: /cairo|القاهره|قاهره|من مصر/,
  giza: /giza|جيزه/,
  alexandria: /alex|اسكندريه/,
  fayoum: /fayo?um|faiyum|فيوم/,
  hurghada: /hurghada|غردقه/,
  marsa_alam: /marsa alam|مرسي علم/,
  sharm_el_sheikh: /sharm|شرم/,
  dahab: /dahab|دهب/,
  luxor: /luxor|اقصر/,
  aswan: /aswan|اسوان/,
  siwa: /siwa|سيوه/,
};
const LANGUAGE_WORDS: Record<string, RegExp> = {
  en: /english|انجليز|انكليز/,
  ar: /arabic|عربي/,
  de: /german|deutsch|الماني/,
  fr: /french|francais|فرنسي/,
  it: /italian|ايطالي/,
  es: /spanish|اسباني/,
  ru: /russian|روسي/,
};
const STYLE_WORDS: Record<string, RegExp> = {
  village: /home|village|بيتي|ريفي|فلاحي|بلدي/,
  bedouin: /bedouin|بدوي|زرب/,
  bbq: /bbq|barbecue|barbeque|grill|مشوي|مشاوي|شواء|باربكيو/,
  restaurant: /restaurant|مطعم|hotel|فندق/,
  box: /box|packed|بوكس|علبه/,
};

/** The quote with the words of the text beside it. */
function saidBy(quote: string, source: Source, beside = 40): Said {
  const words = plain(quote);
  const at = positionOf(quote, source);
  return {
    words,
    around: source.plain.slice(Math.max(0, at - beside), at + words.length + beside),
  };
}

/** Naming a price in pounds, whole, in these words, for one person. */
function isPrice(value: unknown, quote: string, source: Source): value is number {
  const words = folded(quote);
  // "50 USD" in the text, although the AI copied only "price: 50".
  const amount = `${Number(value)}(?:\\.0+)?`;
  const foreign = new RegExp(
    `${FOREIGN} ?${amount}(?![\\d.]*\\d)|(?<![\\d.])${amount} ?${FOREIGN}`,
    "u",
  );
  return (
    wholeIn(value, LIMITS.egp) &&
    holdsNumber(quote, value) &&
    /\d/.test(plain(quote)) &&
    !FOREIGN_MONEY.test(words) &&
    !foreign.test(source.folded) &&
    // Other money anywhere in the text: a price counts only when its own amount says pounds.
    (!FOREIGN_MONEY.test(source.folded) ||
      new RegExp(
        `(?<![\\d.])${amount} ?${POUNDS}(?!\\p{L})|(?<!\\p{L})${POUNDS} ?${amount}(?![\\d.]*\\d)`,
        "u",
      ).test(source.plain)) &&
    !RANGE.test(words) &&
    !WHOLE_GROUP.test(words)
  );
}

/** What one short question may be answered with, or null when the words do not say it. */
function valueOf(
  id: AnswerId,
  field: Field,
  value: unknown,
  quote: string,
  source: Source,
): string | number | null {
  if (!isQuoted(quote, source)) return null;
  const said = saidBy(quote, source);
  const { words } = said;
  if (id === "childPrice" || id === "childMaxAge" || id === "children") {
    // The word for child may stand just before or after the copied words.
    if (!CHILD.test(saidBy(quote, source, 25).around)) return null;
  }
  switch (field.kind) {
    case "pick":
      if (typeof value !== "string" || !field.codes.includes(value)) return null;
      // Drinks are asked as part of the price.
      if (id === "drinks" && value !== "none") {
        if (!INCLUDED.test(source.plain) || NOT_INCLUDED.test(words)) return null;
      }
      return meansCode(id, value, said) ? value : null;
    case "number": {
      if (typeof value !== "number") return null;
      // The AI may have counted "under 12" down to 11 already, or not.
      const under = id === "childMaxAge" && UNDER.test(words);
      const number = under && holdsNumber(quote, value) ? value - 1 : value;
      return wholeIn(number, field.range) &&
        holdsNumber(quote, under ? number + 1 : number) &&
        meansNumber(id, said)
        ? number
        : null;
    }
    case "minutes": {
      const lengths = minutesIn(quote);
      return wholeIn(value, field.range) &&
        lengths !== null &&
        lengths.includes(value) &&
        meansNumber(id, said)
        ? value
        : null;
    }
    case "time":
      return typeof value === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(value) &&
        holdsTime(quote, value)
        ? value
        : null;
    case "price":
      return isPrice(value, quote, source) &&
        TRIP_PRICE.test(said.around) &&
        !OTHER_COST.test(words)
        ? value
        : null;
    case "words":
      return typeof value === "string" ? ownWords(value, LIMITS.ownName, source) : null;
    case "several":
      return null;
  }
}

/** The agency's own words as the form keeps them, or null when the text does not hold them. */
function ownWords(value: string, range: { min: number; max: number }, source: Source) {
  const text = typedText(value);
  if (text.length < range.min || text.length > range.max) return null;
  if (containsContact(text) || !isQuoted(text, source)) return null;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "We do not visit the lagoon": its name is there, and the trip does not go. */
const leftOut = (quote: string, source: Source) => {
  const at = positionOf(quote, source);
  return LEFT_OUT.test(source.plain.slice(Math.max(0, at - 30), at)) || LEFT_OUT.test(plain(quote));
};

/** One word of a list with several answers. */
function saysCode(
  id: AnswerId,
  code: string,
  quote: string,
  source: Source,
  options: TripOptions,
): boolean {
  const words = plain(quote);
  if (id === "cities") return CITY_WORDS[code]?.test(words) ?? false;
  if (id === "languages") return LANGUAGE_WORDS[code]?.test(words) ?? false;
  if (id === "meetingPoints") {
    const point = options.meetingPoints.find((item) => item.code === code);
    return point !== undefined && namesPlace(point, quote, options.destinations);
  }
  // "Not suitable for" may stand well before the last of a list.
  return meansCode(id, code, saidBy(quote, source, 120));
}

export function cleanReading(
  replies: { answers: unknown; plan: unknown },
  text: string,
  options: TripOptions,
  draft: Answers,
): Reading {
  const source = sourceOf(text);
  const fields = fieldsFor(options);
  const unclear = new Set<AnswerId>();
  const found = new Map<AnswerId, { value: unknown; said: string[] }>();

  for (const [key, item] of entries(replies.answers)) {
    const id = key as AnswerId;
    const field = Object.hasOwn(fields, key) ? fields[id] : undefined;
    if (!field) continue;
    if (field.kind === "several") {
      const codes = entries(item).flatMap(([code, words]) =>
        field.codes.includes(code) &&
        isQuoted(wordsOf(words), source) &&
        saysCode(id, code, wordsOf(words), source, options)
          ? [{ code, words: wordsOf(words) }]
          : [],
      );
      if (codes.length === 0) continue;
      found.set(id, {
        value: codes.map(({ code }) => code),
        said: [...new Set(codes.map(({ words }) => words))],
      });
      continue;
    }
    if (!isObject(item)) continue;
    const said = wordsOf(item.q);
    const first = valueOf(id, field, item.v, said, source);
    const second = valueOf(id, field, item.v2, wordsOf(item.q2), source);
    if (first !== null && second !== null && first !== second) {
      // The return time beside the start, or the child price beside the adult's, is no second answer.
      const beside = { start: "end", end: "start", price: "childPrice", childPrice: "price" }[key];
      const other = isObject(replies.answers) && beside ? replies.answers[beside] : undefined;
      if (!(isObject(other) && other.v === second)) {
        unclear.add(id);
        continue;
      }
    }
    if (first === null) continue;
    // The trip has one price for everyone: one for Egyptians and one for foreigners is the agency's call.
    if (field.kind === "price" && NATIONALITY.test(saidBy(said, source).around)) unclear.add(id);
    else found.set(id, { value: first, said: [said] });
  }

  // Two different prices for one person: neither is proposed.
  const amounts = new Set(
    [...source.plain.matchAll(PERSON_PRICE)].map((match) => match[1] ?? match[2] ?? match[3]),
  );
  if (amounts.size > 1 && found.has("price")) {
    found.delete("price");
    unclear.add("price");
  }

  // Leaving and coming back later with no night named anywhere: a day trip.
  const start = found.get("start");
  const end = found.get("end");
  if (
    start &&
    end &&
    String(start.value) < String(end.value) &&
    !found.has("length") &&
    !found.has("nights") &&
    !found.has("stay") &&
    draft.length === undefined &&
    !NIGHTS.test(source.plain)
  ) {
    found.set("length", { value: "day", said: [...new Set([...start.said, ...end.said])] });
  }
  // A place to sleep in the agency's own words is the list's "other".
  const stay = found.get("stayOther");
  if (stay && !found.has("stay")) found.set("stay", { value: OTHER, said: stay.said });
  else found.delete("stayOther");

  const points = found.get("meetingPoints");
  if (points) {
    // Naming the meeting point says how travelers join, and that the trip leaves from its city.
    if (!found.has("join") && draft.join === undefined) {
      found.set("join", { value: "meeting", said: points.said });
    }
    const cityOf = (code: unknown) =>
      options.meetingPoints.find((point) => point.code === code)?.city;
    // One point in each city: with two named, the agency picks.
    const codes = points.value as string[];
    const cities = codes.map(cityOf);
    points.value = codes.filter(
      (_, at) => cities.indexOf(cities[at]) === cities.lastIndexOf(cities[at]),
    );
    if ((points.value as string[]).length === 0) {
      found.delete("meetingPoints");
      unclear.add("meetingPoints");
    }
    if (!found.has("cities") && draft.cities === undefined) {
      found.set("cities", { value: [...new Set(cities)], said: points.said });
    }
  }
  // Every traveler brings an ID, so the form never lets anyone untick it.
  const bring = found.get("bring");
  if (bring) bring.value = [...new Set([...BRING_ALWAYS, ...(bring.value as string[])])];

  const proposals: Proposal[] = [];
  for (const id of Object.keys(fields) as AnswerId[]) {
    const answer = found.get(id);
    if (!answer || unclear.has(id)) continue;
    const given = answersSchema.safeParse({ [id]: answer.value });
    if (given.success) {
      proposals.push({ kind: "answer", key: id, id, given: given.data, said: answer.said });
    }
  }
  const length = (found.get("length")?.value ?? draft.length) as Answers["length"];
  const plan = planOf(replies.plan, source, options, draft.destination, length);
  // The amount of an activity, in the same words, is not the price of the trip.
  const price = found.get("price");
  const taken = plan.some(
    (item) =>
      item.kind === "activityPrice" &&
      [item.egp, item.foreignEgp].includes(price?.value as number) &&
      item.said.some((words) => plain(words).includes(plain(price?.said[0] ?? ""))),
  );
  return {
    proposals: [...proposals.filter(({ key }) => !(taken && key === "price")), ...plan],
    unclear: [...unclear],
    missed: null,
  };
}

// ------------------------------------------------------------------------------ the plan

function planOf(
  plan: unknown,
  source: Source,
  options: TripOptions,
  destination: string | undefined,
  length: Answers["length"],
): Proposal[] {
  if (!isObject(plan)) return [];
  const places = options.places.filter(isPlaceOf(destination));
  const saysIncluded = INCLUDED.test(source.plain);
  const seen = new Set<string>();
  const stops: { stop: Stop; said: string[]; at: number; prices: Proposal[] }[] = [];

  const add = (
    item: Record<string, unknown>,
    named: Pick<Stop, "place" | "placeName">,
    said: string,
    names: readonly string[],
  ) => {
    const key = placeKey(named);
    if (seen.has(key)) return;
    const { typed, words, prices } = activitiesOf(item.do, key, source, saysIncluded);
    const quotes = [...new Set([said, ...words])].filter((quote) => isQuoted(quote, source));
    // The AI copied its words wrongly, but the listed place's own name is there.
    if (quotes.length === 0) quotes.push(...names.filter((name) => isQuoted(name, source)));
    if (quotes.length === 0 || quotes.every((quote) => leftOut(quote, source))) return;
    const minutes = isObject(item.minutes) ? item.minutes : {};
    const stay = wordsOf(minutes.q);
    const long =
      wholeIn(minutes.v, LIMITS.stopMinutes) &&
      isQuoted(stay, source) &&
      (minutesIn(stay) ?? []).includes(minutes.v);
    if (long && !quotes.some((quote) => plain(quote).includes(plain(stay)))) quotes.push(stay);
    const day = { min: 1, max: LIMITS.nights.max + 1 };
    const stop = answersSchema.safeParse({
      stops: [
        {
          ...named,
          ...(length === "overnight" && wholeIn(item.day, day) ? { day: item.day } : {}),
          ...(long ? { minutes: minutes.v } : {}),
          doing: [],
          ...(typed.length > 0 ? { typed } : {}),
        },
      ],
    });
    if (!stop.success || !stop.data.stops?.[0]) return;
    seen.add(key);
    stops.push({
      stop: stop.data.stops[0],
      said: quotes,
      at: Math.min(...quotes.map((quote) => positionOf(quote, source))),
      prices,
    });
  };

  for (const [code, item] of entries(plan.stops)) {
    const place = places.find((option) => option.code === code);
    if (!place || !isObject(item)) continue;
    // The text itself must name the place. The AI's words for it may be another part of the text.
    if (!namesPlace(place, source.plain, options.destinations)) continue;
    add(item, { place: code }, wordsOf(item.q), [place.label, place.labelAr]);
  }
  for (const item of Array.isArray(plan.other) ? plan.other : []) {
    if (!isObject(item) || typeof item.name !== "string") continue;
    const name = ownWords(item.name, LIMITS.ownName, source);
    // A place that is in the list, or the trip's own destination, is not another place.
    const known =
      name !== null &&
      (places.some((place) => namesPlace(place, name, options.destinations)) ||
        options.destinations.some((to) =>
          [to.name, to.nameAr].some((label) => label && plain(label) === plain(name)),
        ));
    if (name && !known) add(item, { place: OTHER, placeName: name }, wordsOf(item.q), []);
  }

  // By day, then in the text's own order; a stop without its day goes last.
  const dayOf = ({ stop }: { stop: Stop }) => stop.day ?? LIMITS.nights.max + 2;
  stops.sort((a, b) => dayOf(a) - dayOf(b) || a.at - b.at);
  const kept = stops.slice(0, LIMITS.stops);
  const onPlan = new Set(kept.map(({ stop }) => stop.place));
  return [
    ...kept.map(({ stop, said }): Proposal => ({
      kind: "stop",
      key: `stop:${placeKey(stop)}`,
      stop,
      said,
    })),
    ...mealsOf(plan.meals, source, options, onPlan, length, saysIncluded),
    ...kept.flatMap(({ prices }) => prices),
  ];
}

function activitiesOf(list: unknown, place: string, source: Source, saysIncluded: boolean) {
  const typed: Typed[] = [];
  const words: string[] = [];
  const prices: Proposal[] = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (!isObject(item) || typeof item.name !== "string" || typed.length === LIMITS.typed) continue;
    const quote = wordsOf(item.q);
    const text = ownWords(item.name, LIMITS.typedText, source);
    if (!text || !isQuoted(quote, source)) continue;
    if (typed.some((other) => typedKey(other.text) === typedKey(text))) continue;
    const said = plain(quote);
    // The price beside another activity's name is not this one's.
    const at = positionOf(quote, source);
    const beside = ` ${source.plain.slice(Math.max(0, at - 25), at)} ${said} `;
    const near = plain(text)
      .split(" ")
      .some((word) => word.length > 2 && beside.includes(word));
    const priced = (value: unknown): value is number => near && isPrice(value, quote, source);
    const pair =
      priced(item.egp) &&
      priced(item.foreignEgp) &&
      item.egp !== item.foreignEgp &&
      NATIONALITY.test(said);
    // One price for two groups of people, with only one of them read: the agency is asked.
    const egp = pair || (priced(item.egp) && !NATIONALITY.test(said)) ? (item.egp as number) : null;
    // Its own price means it is not in the trip price.
    const extra =
      egp !== null || (item.cost === "extra" && (NOT_INCLUDED.test(said) || CHOICE.test(said)));
    const included = !extra && item.cost === "included" && saysIncluded && !NOT_INCLUDED.test(said);
    const optional =
      extra && item.optional === "yes" && CHOICE.test(said)
        ? "yes"
        : extra && item.optional === "no" && MUST.test(said)
          ? "no"
          : undefined;
    typed.push({
      text,
      ...(extra ? { cost: "extra" as const } : included ? { cost: "included" as const } : {}),
      ...(optional ? { optional } : {}),
    });
    words.push(quote);
    if (egp !== null) {
      prices.push({
        kind: "activityPrice",
        key: `price:${place}:${typedKey(text)}`,
        place,
        activity: text,
        egp,
        ...(pair ? { foreignEgp: item.foreignEgp as number } : {}),
        said: [quote],
      });
    }
  }
  return { typed, words, prices };
}

function mealsOf(
  meals: unknown,
  source: Source,
  options: TripOptions,
  onPlan: ReadonlySet<string>,
  length: Answers["length"],
  saysIncluded: boolean,
): Proposal[] {
  return entries(meals).flatMap(([id, item]): Proposal[] => {
    if (!(MEALS as readonly string[]).includes(id) || !isObject(item)) return [];
    const quote = wordsOf(item.q);
    const said = plain(quote);
    if (!isQuoted(quote, source)) return [];
    const included = item.cost === "included" && saysIncluded && !NOT_INCLUDED.test(said);
    if (!included && item.cost !== "extra") return [];
    const style = MEAL_STYLES.find((code) => code === item.style && STYLE_WORDS[code]?.test(said));
    const place = options.places.find((option) => option.code === item.at);
    const at =
      length === "overnight"
        ? undefined
        : place && onPlan.has(place.code) && namesPlace(place, quote, options.destinations)
          ? place.code
          : item.at === ON_THE_ROAD && ON_THE_WAY.test(said)
            ? ON_THE_ROAD
            : undefined;
    const meal: Meal = {
      id: id as Meal["id"],
      cost: included ? "included" : "extra",
      ...(included && style ? { style } : {}),
      ...(included && at ? { at } : {}),
    };
    return [{ kind: "meal", key: `meal:${id}`, meal, said: [quote] }];
  });
}
