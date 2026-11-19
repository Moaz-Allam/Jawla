// Spec 0006 AC-7, rule 3: public agency text (About, the title, the office area, the names, photo captions) never holds contact
// details, so tourists cannot bypass the platform from an agency page (brief §7). The database has
// the same rule as `private.contact_in_text` (migration `agency_media`); keep the two in step. It is a
// heuristic by design: a harmless run of 9 digits is refused too, and the admin rewords it.

/**
 * Something@something.something. Written with single characters around the `@` (the same matches
 * as `[^\s@]+@[^\s@]+\.[^\s@]+`) so it runs in linear time on long text (security review 08a).
 */
const EMAIL = /[^\s@]@[^\s@]+\.[^\s@]/;

/** A scheme or `www.` followed by anything. */
const WEB_START = /(?:https?:\/\/|www\.)\S/i;

/**
 * A name ending in a common web suffix ("agency.com", "nile-tours.eg"). Travel words such as
 * "tours" and "travel" are left out on purpose: "boats.Tours" is a missing space, not an address.
 */
const WEB_SUFFIX =
  /(?:^|[^\p{L}\p{N}_-])[\p{L}\p{N}-]+\.(?:com|net|org|info|biz|eg|io|co|me|app|site|online|world|link|ly)(?=$|[^\p{L}\p{N}_-])/iu;

/** 9 or more digits (Western or Arabic) with only spaces, dots, dashes, or brackets between them. */
const PHONE = /[0-9٠-٩۰-۹](?:[\s.()-]*[0-9٠-٩۰-۹]){8,}/;

/** True when the text looks like it holds an email address, a web address, or a phone number. */
export function containsContact(text: string | null | undefined): boolean {
  if (!text) return false;
  return EMAIL.test(text) || WEB_START.test(text) || WEB_SUFFIX.test(text) || PHONE.test(text);
}
