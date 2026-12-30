// Rule 3: tourist PII never goes to logs, analytics, or error tools. Identify bookings by reference,
// trips by id/slug. Keys are matched by word, so `customerName`, `lead_traveler_email`, and
// `contactNumber` are all dropped (and so is a harmless `tripName`: use `tripSlug`).

const PII_WORDS = new Set([
  "name",
  "names",
  "fullname",
  "firstname",
  "lastname",
  "email",
  "mail",
  "phone",
  "mobile",
  "tel",
  "whatsapp",
  "nationality",
  "passport",
  "address",
  "contact",
  "birth",
  "dob",
  // Secrets (spec 0002 AC-16): temporary passwords must never reach logs or analytics.
  "password",
  "passwords",
]);

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_CANDIDATE = /\+?\d[\d\s().-]{7,}\d/g;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REDACTED = "[redacted]";

type Attr = string | number | boolean | null | undefined;

function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function isPiiKey(key: string): boolean {
  return keyWords(key).some((word) => PII_WORDS.has(word));
}

function looksLikePhone(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, "").length;
  return digits >= 9 && digits <= 15 && !ISO_DATE_TIME.test(candidate.trim());
}

/** Redacts emails and phone numbers inside free text; leaves dates, times, and UUIDs alone. */
export function redactText(text: string): string {
  const trimmed = text.trim();
  if (ISO_DATE_TIME.test(trimmed) || UUID.test(trimmed)) return text;
  if (EMAIL.test(text)) return REDACTED;
  const hasPhone = [...text.matchAll(PHONE_CANDIDATE)].some(([c]) => looksLikePhone(c));
  return hasPhone ? REDACTED : text;
}

// `q` is the listing's search text (spec 0005 AC-16): free text a visitor may fill with a name or a
// phone number, so it never leaves the address bar for analytics, replay, or error reports.
// Sentry's span filter (`sentryDataCollection` in sentry.shared.ts) reads this same list.
export const SENSITIVE_PARAMS = [
  "token",
  "email",
  "phone",
  // spec 0009 AC-14: the admin booking search's email, phone, or name
  "customer",
  "code",
  "access_token",
  "refresh_token",
  "q",
  // Spec 0007 AC-16: a booking reference typed in the agency portal's filter.
  "ref",
  // Spec 0033 AC-25: the offer a traveler opened; events carry counts only, never an id.
  "offer",
  // Spec 0016 AC-3: sign in's return address, which can carry another page's query (search text).
  "next",
  // Spec 0027 security review: a signed R2 address (an upload URL in the browser, a lookup or
  // delete on the server) never reaches a breadcrumb, span, or replay with its signature.
  "X-Amz-Signature",
  "X-Amz-Credential",
];

/**
 * Removes query parameters that can carry access tokens, contact details, or search text, and the
 * same keys from a fragment written as parameters (`#access_token=…`, Supabase Auth's implicit
 * redirect shape; spec 0012 security review L4). A plain `#section` fragment stays.
 */
export function stripSensitiveParams(value: string): string {
  if (!/^https?:\/\//.test(value) && !value.startsWith("/")) return value;
  // No query or fragment, nothing to strip: keeps this cheap on the replay recorders' hot path.
  if (!value.includes("?") && !value.includes("#")) return value;
  try {
    const url = new URL(value, "http://placeholder.local");
    let changed = false;
    for (const param of SENSITIVE_PARAMS) {
      if (url.searchParams.has(param)) {
        url.searchParams.delete(param);
        changed = true;
      }
    }
    if (url.hash.includes("=")) {
      const fragment = new URLSearchParams(url.hash.slice(1));
      let fragmentChanged = false;
      for (const param of SENSITIVE_PARAMS) {
        if (fragment.has(param)) {
          fragment.delete(param);
          fragmentChanged = true;
        }
      }
      if (fragmentChanged) {
        const rest = fragment.toString();
        url.hash = rest ? `#${rest}` : "";
        changed = true;
      }
    }
    if (!changed) return value;
    return value.startsWith("/") ? `${url.pathname}${url.search}${url.hash}` : url.toString();
  } catch {
    return value;
  }
}

/** Whether an address carries a parameter stripSensitiveParams removes (search text, tokens). */
export function hasSensitiveParams(value: string): boolean {
  return stripSensitiveParams(value) !== value;
}

const MAX_SCRUB_DEPTH = 64;

/**
 * Applies stripSensitiveParams to every string in a JSON shaped value. Copies only the branches that
 * change, so an event without such URLs comes back as the same object.
 */
function stripSensitiveParamsDeep(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return stripSensitiveParams(value);
  if (!value || typeof value !== "object" || depth >= MAX_SCRUB_DEPTH) return value;
  if (Array.isArray(value)) {
    let copy: unknown[] | null = null;
    for (let index = 0; index < value.length; index++) {
      const next = stripSensitiveParamsDeep(value[index], depth + 1);
      if (next !== value[index]) (copy ??= value.slice())[index] = next;
    }
    return copy ?? value;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const entries = Object.entries(value);
  // Some events key data by page address (PostHog heatmaps: `{ "<address>": [...] }`), so a key that
  // is an address loses its sensitive parameters too; keys that collapse to one address merge.
  if (entries.some(([key]) => stripSensitiveParams(key) !== key)) {
    const merged = new Map<string, unknown>();
    for (const [key, item] of entries) {
      const cleanKey = stripSensitiveParams(key);
      const next = stripSensitiveParamsDeep(item, depth + 1);
      merged.set(cleanKey, merged.has(cleanKey) ? mergeValues(merged.get(cleanKey), next) : next);
    }
    return Object.fromEntries(merged);
  }
  let copy: Record<string, unknown> | null = null;
  for (const [key, item] of entries) {
    const next = stripSensitiveParamsDeep(item, depth + 1);
    if (next !== item) (copy ??= { ...(value as Record<string, unknown>) })[key] = next;
  }
  return copy ?? value;
}

/** Joins the values of two keys that became the same address: lists append, objects combine. */
function mergeValues(first: unknown, second: unknown): unknown {
  if (Array.isArray(first) && Array.isArray(second)) return [...first, ...second];
  const plain = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  if (plain(first) && plain(second)) return { ...first, ...second };
  return second;
}

/**
 * Session replay events carry URLs in their meta event (`data.href`, G1 review 2026-10-11) and in
 * recorded DOM attributes: a search page repeats `q` in its links, `og:url`, and alternates (spec 0005
 * AC-16). Strips the same parameters from every URL anywhere in the event. PostHog runs it on
 * `$snapshot_data`; Sentry runs it on its own replay events only (breadcrumbs, navigation spans),
 * never on DOM snapshots, so Sentry's replay pauses on such addresses instead (instrumentation-client).
 */
export function scrubRecordingEvent<T>(event: T): T {
  return stripSensitiveParamsDeep(event) as T;
}

// Autocapture describes a clicked element as one string, with links as href="…" and attr__href="…".
const CHAIN_HREF = /((?:attr__)?href=")([^"]*)"/g;

type AnalyticsEvent = {
  properties?: Record<string, unknown>;
  $set?: unknown;
  $set_once?: unknown;
};

/**
 * PostHog attaches the page address in more places than `$current_url` (`$session_entry_url`,
 * `$set_once.$initial_current_url`, autocapture's `$elements_chain`, replay meta events): strip
 * sensitive parameters from all of them (spec 0005 AC-16).
 */
export function scrubAnalyticsEvent<T extends AnalyticsEvent>(event: T): T {
  const scrubbed = stripSensitiveParamsDeep(event) as T;
  const chain = scrubbed.properties?.$elements_chain;
  if (typeof chain !== "string") return scrubbed;
  const clean = chain.replace(
    CHAIN_HREF,
    (_match, prefix: string, url: string) => `${prefix}${stripSensitiveParams(url)}"`,
  );
  if (clean === chain) return scrubbed;
  return { ...scrubbed, properties: { ...scrubbed.properties, $elements_chain: clean } };
}

/** Drops PII-named keys and redacts email/phone-looking values. Shallow: attributes are flat. */
export function scrubPii(attributes: Record<string, Attr>): Record<string, Attr> {
  const out: Record<string, Attr> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (isPiiKey(key)) continue;
    out[key] = typeof value === "string" ? redactText(value) : value;
  }
  return out;
}
