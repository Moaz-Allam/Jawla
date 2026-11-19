// Spec 0006 AC-7, rule 3: public agency text (About, the title, the office area, the names, photo captions) never holds contact
// details, so tourists cannot bypass the platform from an agency page (brief §7). The database has
// the same rule as `private.contact_in_text` (migrations `agency_media`, `contact_rule_hardening`);
// keep the two in step, character for character, and keep vitest and pgTAP 080 on one case list. It
// is a heuristic by design: a harmless run of 9 digits is refused too, and the admin rewords it.

/**
 * Bidi overrides (U+202D, U+202E) are refused outright: they show text in another order than it is
 * stored ("\u202Emoc.srout" reads as "tours.com"). Embeddings and isolates are common in pasted
 * Arabic and are only stripped (below).
 */
const BIDI_OVERRIDE = /[\u202D\u202E]/;

/** A direction mark or isolate right next to a dot or an at sign: it can reorder an address. */
const MARK_AT_ADDRESS =
  /[\u200E\u200F\u061C\u2066-\u2069][.@]|[.@][\u200E\u200F\u061C\u2066-\u2069]/;

/**
 * Removed before matching only (the stored text keeps them): soft hyphen, combining marks (incl. the
 * keycap U+20E3 and Arabic harakat), Hangul fillers, Mongolian selectors, Khmer inherent vowels, zero
 * width space and joiners, direction marks, embeddings and isolates, word joiner and invisible
 * operators, variation selectors, byte order mark, interlinear annotations, tag characters. Then NFKC
 * folds fullwidth and styled letters and digits, the fullwidth dot and at sign, and Unicode spaces.
 */
const INVISIBLE =
  /[\u00AD\u0300-\u036F\u0610-\u061A\u061C\u064B-\u065F\u0670\u06D6-\u06ED\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u20D0-\u20FF\u3164\uFE00-\uFE0F\uFE20-\uFE2F\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;

/** Dots that browsers or readers take for a full stop (ideographic, Urdu), read as `.`. */
const DOT_LOOKALIKE = /[\u3002\u06D4]/g;

const SUFFIXES =
  "com|net|org|info|biz|eg|io|co|me|app|site|online|world|link|ly|ee|be|gl|bio|cc|tv|gg|ai";

/**
 * Something@something.something. Written with single characters around the `@` (the same matches
 * as `[^\s@]+@[^\s@]+\.[^\s@]+`) so it runs in linear time on long text (security review 08a).
 */
const EMAIL = /[^\s@]@[^\s@]+\.[^\s@]/;

/** A scheme or `www.` followed by anything. */
const WEB_START = /(?:https?:\/\/|www\.)\S/i;

/**
 * A name ending in a common web suffix ("agency.com", "nile-tours.eg", "linktr.ee"). Travel words
 * such as "tours" and "travel" are left out on purpose: "boats.Tours" is a missing space, not an
 * address.
 */
const WEB_SUFFIX = new RegExp(
  `(?:^|[^\\p{L}\\p{N}_-])[\\p{L}\\p{N}-]+\\.(?:${SUFFIXES})(?=$|[^\\p{L}\\p{N}_-])`,
  "iu",
);

/** The same with a space before the dot ("niletours .com", "gmail . com"); prose never does that. */
const SPACED_SUFFIX = new RegExp(
  `[\\p{L}\\p{N}-]\\s+\\.\\s*(?:${SUFFIXES})(?=$|[^\\p{L}\\p{N}_-])`,
  "iu",
);

/**
 * 9 or more digits (Western, Arabic, or Persian) with up to 3 separators between each, checked on the
 * text with every space removed: dots, dashes of any kind, brackets, slashes, underscores, pipes, plus,
 * asterisks, tildes, quotes, bullets, the Arabic tatweel and separators. Commas and colons are not
 * separators, so prices, lists, and times stay allowed.
 */
const PHONE =
  /[0-9٠-٩۰-۹](?:[.()[\]{}/\\|_+*~'"·•\u0640\u066B\u066C\u2010-\u2015\u2018-\u201F\u2212-]{0,3}[0-9٠-٩۰-۹]){8,}/;

/** A social handle: an at sign right before 3 or more name characters ("@niletours", "IG:@nile"). */
const HANDLE = /(?:^|[^A-Za-z0-9_.])@[A-Za-z0-9_.]{3,}/;

/** An address spelled out to dodge the rule: "[at]", "(dot)", "[.]", "dot com". */
const SPELLED =
  /[[({]\s*(?:at|dot|\.)\s*[\])}]|(?:^|[^A-Za-z0-9])dot\s*(?:com|net|org|eg)(?![A-Za-z0-9])/i;

/** The text as the rule reads it: invisible characters removed, NFKC, dot lookalikes as `.`. */
export function contactRuleText(text: string): string {
  return text.replace(INVISIBLE, "").normalize("NFKC").replace(DOT_LOOKALIKE, ".");
}

/** True when the text looks like it holds an email address, a web address, or a phone number. */
export function containsContact(text: string | null | undefined): boolean {
  if (!text) return false;
  if (BIDI_OVERRIDE.test(text) || MARK_AT_ADDRESS.test(text)) return true;
  const value = contactRuleText(text);
  return (
    EMAIL.test(value) ||
    WEB_START.test(value) ||
    WEB_SUFFIX.test(value) ||
    SPACED_SUFFIX.test(value) ||
    PHONE.test(value.replace(/\s+/g, "")) ||
    HANDLE.test(value) ||
    SPELLED.test(value)
  );
}
