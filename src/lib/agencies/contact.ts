// Spec 0006 AC-7, rule 3: public agency text (About, the title, the office area, the names, photo captions) never holds contact
// details, so tourists cannot bypass the platform from an agency page (brief §7). The database has
// the same rule as `private.contact_in_text` (migrations `agency_media`, `contact_rule_hardening`);
// keep the two in step, character for character. It is a heuristic by design: a harmless run of 9
// digits is refused too, and the admin rewords it.

/**
 * Bidi overrides and isolates (U+202A to U+202E, U+2066 to U+2069) are refused outright: in a name or a
 * caption they only serve to show text in another order than it is stored ("\u202Emoc.srout" reads as
 * "tours.com").
 */
const BIDI_CONTROL = /[\u202A-\u202E\u2066-\u2069]/;

/**
 * Invisible characters removed before matching only (the stored text keeps them): soft hyphen,
 * combining grapheme joiner, Arabic letter mark, Mongolian vowel separator, zero width space and
 * joiners, left to right and right to left marks, word joiner and invisible operators, deprecated
 * format characters, byte order mark. Then NFKC folds fullwidth and styled letters and digits, the
 * fullwidth dot and at sign, and every Unicode space into their plain forms (security review 08a).
 */
const INVISIBLE = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u2060-\u2064\u206A-\u206F\uFEFF]/g;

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
const WEB_SUFFIX =
  /(?:^|[^\p{L}\p{N}_-])[\p{L}\p{N}-]+\.(?:com|net|org|info|biz|eg|io|co|me|app|site|online|world|link|ly|ee)(?=$|[^\p{L}\p{N}_-])/iu;

/**
 * 9 or more digits (Western, Arabic, or Persian) with up to 3 separators between each: spaces, dots,
 * dashes of any kind, brackets, slashes, underscores, pipes, plus, asterisks, tildes, quotes, bullets.
 * Commas and colons are not separators, so prices, lists, and times stay allowed.
 */
const PHONE = /[0-9٠-٩۰-۹](?:[\s.()[\]{}/\\|_+*~'"·•\u2010-\u2015\u2212-]{0,3}[0-9٠-٩۰-۹]){8,}/;

/** A social handle: an at sign right before 3 or more name characters ("@niletours"). */
const HANDLE = /(?:^|[\s(])@[A-Za-z0-9_.]{3,}/;

/** An address spelled out to dodge the rule: "[at]", "(dot)", "{at}". */
const SPELLED = /[[({]\s*(?:at|dot)\s*[\])}]/i;

/** The text as the rule reads it: invisible characters removed, then NFKC. */
export function contactRuleText(text: string): string {
  return text.replace(INVISIBLE, "").normalize("NFKC");
}

/** True when the text looks like it holds an email address, a web address, or a phone number. */
export function containsContact(text: string | null | undefined): boolean {
  if (!text) return false;
  if (BIDI_CONTROL.test(text)) return true;
  const value = contactRuleText(text);
  return (
    EMAIL.test(value) ||
    WEB_START.test(value) ||
    WEB_SUFFIX.test(value) ||
    PHONE.test(value) ||
    HANDLE.test(value) ||
    SPELLED.test(value)
  );
}
