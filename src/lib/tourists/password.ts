import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/schemas";

// Tourist password rules (spec 0029 part B). Pure, shared by the server actions and the forms; unit
// tested in password.test.ts.

/**
 * AC-B4: 12 characters or more (Supabase Auth's own minimum on this project), at most 72 bytes
 * (bcrypt's limit: an Arabic letter is 2 bytes), not only spaces, and not the account's own email.
 */
export function isAcceptablePassword(password: string, email?: string | null): boolean {
  if ([...password].length < PASSWORD_MIN) return false;
  if (new TextEncoder().encode(password).length > PASSWORD_MAX) return false;
  if (password.trim() === "") return false;
  return !email || password.trim().toLowerCase() !== email.toLowerCase();
}

type Claims = { amr?: unknown } | null | undefined;

/**
 * AC-B3: whether this session was opened with an emailed code in the last `minutes`. Supabase Auth
 * signs `amr` (`{ method: "otp", timestamp }`, seconds) and keeps the first timestamp when the token
 * refreshes, so an old or copied session cannot make itself recent. A little clock skew is allowed.
 */
export function hasRecentCodeSignIn(claims: Claims, minutes: number, nowMs = Date.now()): boolean {
  const amr = claims?.amr;
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (method !== "otp" || typeof timestamp !== "number") return false;
    const age = nowMs / 1000 - timestamp;
    return age >= -60 && age <= minutes * 60;
  });
}

/** AC-B5: the account has a password our server set (`app_metadata`, written by the secret key only). */
export function hasPasswordMark(appMetadata: unknown): boolean {
  return (
    typeof appMetadata === "object" &&
    appMetadata !== null &&
    (appMetadata as { password_set?: unknown }).password_set === true
  );
}
