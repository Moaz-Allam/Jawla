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

const SENSITIVE_PARAMS = ["token", "email", "phone", "code", "access_token", "refresh_token"];

/** Removes query parameters that can carry access tokens or contact details from a URL string. */
export function stripSensitiveParams(value: string): string {
  if (!/^https?:\/\//.test(value) && !value.startsWith("/")) return value;
  try {
    const url = new URL(value, "http://placeholder.local");
    let changed = false;
    for (const param of SENSITIVE_PARAMS) {
      if (url.searchParams.has(param)) {
        url.searchParams.delete(param);
        changed = true;
      }
    }
    if (!changed) return value;
    return value.startsWith("/") ? `${url.pathname}${url.search}${url.hash}` : url.toString();
  } catch {
    return value;
  }
}

/**
 * Session replay events carry the page address in their meta event (`data.href`): strip the same
 * parameters there (G1 review 2026-10-11). Booking pages no longer carry tokens in their address; this
 * is the second line.
 */
export function scrubRecordingEvent<T>(event: T): T {
  if (!event || typeof event !== "object") return event;
  const data = (event as { data?: unknown }).data;
  if (!data || typeof data !== "object") return event;
  const href = (data as { href?: unknown }).href;
  if (typeof href !== "string") return event;
  return { ...event, data: { ...data, href: stripSensitiveParams(href) } };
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
