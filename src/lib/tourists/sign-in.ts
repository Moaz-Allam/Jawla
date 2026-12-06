import { z } from "zod";

// Tourist sign in values (spec 0012 AC-2, AC-3, AC-6). Pure, shared by the server action and the
// browser form; unit tested in tourists.test.ts.

export const EMAIL_MAX_LENGTH = 254;
export const SIGN_IN_CODE_LENGTH = 8;

const emailSchema = z.email().max(EMAIL_MAX_LENGTH);

/**
 * AC-3: trim, lowercase, at most 254 characters, exactly one `@`, and a valid address (Zod). The same
 * form `bookings.lead_email` is stored in, so the list matches it. Null when it is not an email.
 */
export function normalizeTouristEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX_LENGTH) return null;
  if (email.split("@").length !== 2) return null;
  return emailSchema.safeParse(email).success ? email : null;
}

// Arabic Indic (U+0660 to U+0669) and Eastern Arabic Indic (U+06F0 to U+06F9) digits.
const ARABIC_DIGIT = /[٠-٩۰-۹]/g;

/**
 * AC-2: the 8 digit code as typed, Arabic Indic digits turned into plain digits and every space
 * (including no break and thin spaces) removed. Null unless exactly 8 plain digits remain.
 */
export function normalizeSignInCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const code = input
    .replace(ARABIC_DIGIT, (digit) => {
      const point = digit.charCodeAt(0);
      return String(point >= 0x06f0 ? point - 0x06f0 : point - 0x0660);
    })
    .replace(/[\s\u00a0\u2000-\u200b\u202f\u205f\u3000\u2066-\u2069\u200e\u200f-]/g, "");
  return new RegExp(`^\\d{${SIGN_IN_CODE_LENGTH}}$`).test(code) ? code : null;
}

/**
 * AC-6: the email link's `token` (Supabase's hashed token, 56 hex characters today). Checked only
 * for a safe shape, so a change in Supabase's format does not break links; Supabase decides if it
 * is valid. Null for anything else.
 */
export function signInLinkToken(input: unknown): string | null {
  if (typeof input !== "string") return null;
  return /^[A-Za-z0-9_-]{16,256}$/.test(input) ? input : null;
}

/**
 * The link verify type (AC-0, proved on the local stack: both `email` and `magiclink` accept the
 * hashed token of an admin generated magic link, for new and returning tourists; `magiclink` is
 * deprecated in Supabase's client, so `email` is used for the code and the link alike).
 */
export const SIGN_IN_VERIFY_TYPE = "email" as const;
