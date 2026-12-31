import type { AnswerId } from "@/lib/trips/standard/answers";

// Which words can mean which answer (spec 0038 AC-10). The AI's answers go into the draft at once, so its
// word is not enough: the copied words, or in some cases the words beside them, must say it. A text that
// says it in another way costs only a question. Everything here reads text after `plain`: lower case, one
// form of each Arabic letter, spaces for marks.

/** The copied words, and a little more of the text around them. */
export type Said = { words: string; around: string };

const word = (list: string) => new RegExp(`(?<!\\p{L})(?:${list})(?!\\p{L})`, "u");
/** "No", "without", "not". */
const NO = word(
  "no|not|non|never|without|don t|doesn t|isn t|aren t|cannot|can t|لا|لن|لم|ليس|ليست|مش|من غير|بدون|بلا|مفيش|دون|غير",
);
/** Said to keep someone out, or something. */
const KEPT_OUT =
  /not? |non |unsuitable|avoid|cannot|can t|forbid|prohibit|bann?ed|\bban\b|should ?n t|ممنوع|يمنع|محظور|لا |غير |مش |بدون|عدا|ينصح/;

type Rule = RegExp | ((said: Said) => boolean);
/** Every one of them is in the copied words, in any order. */
const all =
  (...rules: RegExp[]): Rule =>
  ({ words }) =>
    rules.every((rule) => rule.test(words));
const yes =
  (rule: RegExp): Rule =>
  ({ words }) =>
    rule.test(words) && !NO.test(words);
const no =
  (rule: RegExp): Rule =>
  ({ words }) =>
    rule.test(words) && NO.test(words);

const CAMP = /camp|tent|مخيم|كامب|خيم/;
const HOTEL = /hotel|resort|فندق|فنادق|اوتيل|منتجع/;
const MEETING =
  /\bmeet|gather|assembl|(?:pick ?up|starting) point|تجمع|التجمع|نتقابل|نتجمع|تقابل|المقابله|اللقاء/;
const SHOP = /shop|souvenir|bazaar|تسوق|بازار|سوفنير|هدايا|متجر|محلات/;
const COOL = /air ?con|\ba ?c\b|climate control|مكيف|تكييف/;
const PHOTOGRAPHER = /photograph|مصور/;
const WATER =
  /\bwater\b(?! (?:sport|shoe|activit|temp|slide|bike|level))|(?<!\p{L})(?:و|ب)?(?:ال)?(?:ماء|مياه|مايه)(?!\p{L})|ميه معدنيه/u;
const TEA = /\btea\b|(?<!\p{L})(?:و|ب)?(?:ال)?شاي(?!\p{L})/u;
const OFF_ROAD =
  /4 ?[x×] ?4|4 ?wd|jeep|land ?cruiser|four wheel|off ?road|جيب|دفع رباعي|لاند ?كروزر/;
const SMALL_BUS =
  /mini ?(?:bus|van)|micro ?bus|hiace|\bvan\b|ميني ?باص|ميكروباص|هايس|هاي اس|فان سياحي/;

const PICKS: Partial<Record<AnswerId, Record<string, Rule>>> = {
  length: {
    day: ({ words }) =>
      /day ?(?:trip|tour|use)|(?:one|full|half|single|same|1) day|يوم واحد|رحله يوم|رحله اليوم|نفس اليوم|اليوم نفسه|يوم كامل|اليوم الواحد/.test(
        words,
      ) && !/night|ليله|ليالي|مبيت/.test(words),
    overnight:
      /overnight|night|sleep|camp|(?:[2-9]|two|three|four|five) days|ليله|ليالي|ليلتين|ليلتان|مبيت|يبيت|نبيت|يومين|ايام|مخيم/,
  },
  stay: {
    camp_shared: all(CAMP, /shar|مشترك/),
    camp_private: all(CAMP, /privat|own tent|خاص/),
    eco_lodge: /lodge|لودج|نزل بيئي/,
    hotel3: all(HOTEL, /\b3\b|three|ثلاث|تلات/),
    hotel4: all(HOTEL, /\b4\b|four|اربع/),
    hotel5: all(HOTEL, /\b5\b|five|خمس/),
    boat_cabin: /boat|cabin|cruise|yacht|مركب|كابينه|قارب|يخت/,
  },
  effort: {
    easy: yes(/easy|gentle|beginner|سهل|بسيط/),
    moderate: yes(/moderate|medium|متوسط/),
    hard: yes(/\bhard\b|difficult|challeng|strenuous|tough|demanding|صعب|شاق|مرهق/),
  },
  shopping: { yes: yes(SHOP), no: no(SHOP) },
  join: {
    meeting: yes(MEETING),
    hotel: ({ words }) =>
      HOTEL.test(words) &&
      /pick|collect|transfer|from (?:your|the|their|any) |ناخذ|ناخد|نمر|توصيل|استقبال|انتقال|من الفندق|من فندق|من الفنادق|من فنادق/.test(
        words,
      ) &&
      !NO.test(words),
    both: all(MEETING, HOTEL),
  },
  vehicle: {
    minibus: yes(SMALL_BUS),
    bus: ({ words }) =>
      /\bbus\b|coach|اتوبيس|باص/.test(words) && !SMALL_BUS.test(words) && !NO.test(words),
    car: ({ words }) =>
      /\bcar\b|sedan|limousine|سياره|عربيه|ملاكي/.test(words) &&
      !OFF_ROAD.test(words) &&
      !NO.test(words),
    four_by_four: yes(OFF_ROAD),
    none: /(?:no|without|not includ\w*) (?:any )?(?:vehicle|transport|transfer|car)|(?:transport\w*|transfers?) (?:is |are )?not|own (?:car|way|transport)|(?:بدون|لا تشمل|لا يشمل|غير شامل|لا نوفر) (?:ال)?(?:مواصلات|انتقالات|نقل|سياره)/,
  },
  ac: { yes: yes(COOL), no: no(COOL) },
  drinks: {
    water_tea: all(WATER, TEA),
    water: yes(WATER),
    none: no(/drink|beverage|water|مشروب|مياه/),
  },
  photography: { yes: yes(PHOTOGRAPHER), no: no(PHOTOGRAPHER) },
  children: {
    same: ({ around }) => /same|نفس/.test(around),
    less: ({ around }) =>
      /\d{2,}|less|cheaper|discount|half|reduced|اقل|خصم|نصف|نص |مخفض|تخفيض/.test(around),
  },
};

const out =
  (rule: RegExp): Rule =>
  ({ words, around }) =>
    rule.test(words) && KEPT_OUT.test(around);
const forThem =
  (rule: RegExp): Rule =>
  ({ words }) =>
    // "1,500 EGP per adult" is a price, not who the trip suits.
    rule.test(words) && !NO.test(words) && !/egp|جنيه|per (?:adult|person)|للفرد/.test(words);
const HEALTH =
  /problem|pain|issue|injur|condition|disease|patient|مشاكل|مشكلات|مشكله|الام |امراض|مرض|اصاب/;

const SEVERAL: Partial<Record<AnswerId, Record<string, Rule>>> = {
  audience: {
    adults: forThem(/adult|grown ?up|كبار|بالغين/),
    families: forThem(/famil|عائل|عايل|للاسر|الاسر/),
    solo: forThem(/solo|alone|single travel|بمفرد|منفرد|لوحد/),
    couples: forThem(/couple|honeymoon|ازواج|زوجين|كابلز|عرسان/),
    groups: forThem(/friends|for groups|اصدقاء|اصحاب|صحاب|للمجموعات/),
  },
  notSuitable: {
    pregnant: out(/pregnan|حامل|حوامل/),
    heart: out(/heart|cardiac|قلب/),
    back: ({ words, around }) =>
      /\bback\b|ظهر|ضهر/.test(words) && HEALTH.test(around) && KEPT_OUT.test(around),
    wheelchair: out(/wheel ?chair|كرسي متحرك|كراسي متحركه|الكراسي المتحركه|الكرسي المتحرك/),
    strollers: out(/stroller|\bpram|buggy|buggies|عربات الاطفال|عربيات الاطفال|عربه اطفال/),
    non_swimmers: out(/swim|سباح|عوم/),
  },
  bring: {
    id: /passport|\bid\b|identity|بطاق|جواز|باسبور/,
    closed_shoes: ({ words }) =>
      /shoe|boots|sneaker|trainers|حذاء|احذيه|جزمه|كوتشي/.test(words) &&
      !/^(?:water|beach|swim) shoes?$/.test(words),
    sandals: /sandal|(?:water|beach|swim) shoe|flip ?flop|صندل|شبشب|كروكس|حذاء للماء|حذاء ماء/,
    comfy: /comfort|loose|light cloth|مريح|ملابس خفيفه|قطني/,
    hat: /\bhats?\b|\bcaps?\b|قبعه|(?<!\p{L})(?:و|ال)?كاب(?!\p{L})|برنيطه|طاقيه/u,
    sunglasses: /sun ?glass|نظار/,
    sunscreen: /sun ?(?:screen|block|cream|lotion)|واقي|صن ?(?:بلوك|سكرين)|كريم شمس/,
    jacket: /jacket|warm|\bcoat|sweater|hoodie|جاكيت|جاكت|ثقيله|تقيله|دافئ|سويتر/,
    swimwear: /swim|bikini|مايوه|سباحه/,
    towel: /towel|فوطه|فوط |منشفه|مناشف|بشكير/,
    backpack: /back ?pack|\bbag\b|rucksack|حقيبه|شنطه/,
    power_bank: /power ?bank|باور ?بانك|شاحن/,
    snacks: /snack|سناك|وجبات خفيفه|وجبه خفيفه|تسالي|مقرمشات/,
    cash: /cash|money|كاش|نقود|فلوس|نقدي/,
    medicine: /medic|pills?\b|دواء|ادوي|دوا/,
  },
  notAllowed: {
    alcohol: out(/alcohol|drugs|\bbeer|كحول|خمور|خمر|مخدرات/),
    smoking: out(/smok|cigar|تدخين|سجاير|سجائر/),
    pets: out(/\bpets?\b|\bdogs?\b|\banimals?\b|حيوان|كلاب/),
    large_bags: out(
      /(?:large|big|heavy|oversized) (?:bag|luggage|suitcase)|suitcase|(?:حقائب|شنط|حقيبه|شنطه) كبيره|الحقائب الكبيره|الشنط الكبيره/,
    ),
    drones: out(/drone|درون|طائرات مسير|الطائرات المسير/),
    touching_coral: out(
      /(?:touch|tak|break|stand|step)\w* .*(?:coral|reef)|(?:لمس|اخذ|كسر|تكسير) .*(?:مرجان|شعاب)/,
    ),
  },
};

/** A bare number says nothing: these need a word that says what is counted. */
const NUMBERS: Partial<Record<AnswerId, RegExp>> = {
  groupMax:
    /max|up to|group|people|person|\bpax\b|travel|guest|seat|passenger|اقصي|حتي|مجموع|فرد|افراد|شخص|اشخاص|مسافر|راكب|ركاب|مقعد|كرسي/,
  groupMin: /\bmin|at least|fewest|no less|اقل|ادني/,
  minAge: /\bage|year|\bold|child|kid|سن |سنه|سنين|عمر|سنوات|اعوام|عام |طفل|اطفال/,
  driveMinutes:
    /driv|\broad\b|\bride\b|away|each way|one way|\bway\b|transfer|by (?:car|bus)|طريق|سواقه|قياده|السفر|مسافه|المشوار|ذهاب|بالسياره|بالعربيه|بالاتوبيس/,
};

/** A listed answer is really said. An id without rules here has its own check in `clean.ts`. */
export function meansCode(id: AnswerId, code: string, said: Said): boolean {
  const rule = (PICKS[id] ?? SEVERAL[id])?.[code];
  if (!rule) return false;
  return typeof rule === "function" ? rule(said) : rule.test(said.words);
}
export const meansNumber = (id: AnswerId, { around }: Said): boolean =>
  NUMBERS[id]?.test(`${around} `) ?? true;
