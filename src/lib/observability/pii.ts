// Rule 3: tourist PII never goes to logs, analytics, or error tools. Identify bookings by reference instead.

const PII_KEY =
  /(^|[_-])(full_?name|first_?name|last_?name|name|email|e_?mail|phone|mobile|whatsapp|nationality|passport|national_?id|address)($|[_-])/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /\+?\d[\d\s().-]{7,}\d/;

export const REDACTED = "[redacted]";

type Attr = string | number | boolean | null | undefined;

/** Drops PII-named keys and redacts email/phone-looking values. Shallow: attributes are flat. */
export function scrubPii(attributes: Record<string, Attr>): Record<string, Attr> {
  const out: Record<string, Attr> = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (PII_KEY.test(key)) continue;
    if (typeof value === "string" && (EMAIL.test(value) || PHONE.test(value))) {
      out[key] = REDACTED;
    } else {
      out[key] = value;
    }
  }
  return out;
}
