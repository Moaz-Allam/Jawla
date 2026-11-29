// Pure helpers for the admin two step page (spec 0011 AC-3 to AC-5). Unit tested in two-step.test.ts.
// The code itself never leaves the browser except to Supabase Auth; nothing here stores or logs it.

/** Authenticator codes are exactly 6 digits (RFC 6238 default, as Supabase Auth issues them). */
export const CODE_LENGTH = 6;

/** What was typed, without spaces (some apps show the code as "123 456"). */
export function normalizeCode(raw: string): string {
  return raw.replace(/\s+/g, "");
}

/** Checked before any call to Supabase Auth (AC-5). */
export function isSixDigitCode(code: string): boolean {
  return /^[0-9]{6}$/.test(code);
}

export type TwoStepError =
  "invalid_code" | "rate_limited" | "replaced" | "signed_out" | "unexpected";

/**
 * Maps a Supabase Auth MFA error to the page's message (AC-3, AC-5). A wrong or expired code keeps
 * the session at aal1. During setup, a missing factor means another tab started a new setup (each
 * setup removes the pending ones first).
 */
export function mapTwoStepError(
  error: { code?: string; status?: number; name?: string },
  mode: "setup" | "code",
): TwoStepError {
  // Finishing the code in another browser ends this user's other password only sessions
  // (Supabase Auth); so does an owner reset. The admin signs in again.
  if (error.code === "session_not_found" || error.name === "AuthSessionMissingError") {
    return "signed_out";
  }
  if (error.status === 429 || error.code === "over_request_rate_limit") return "rate_limited";
  if (error.code === "mfa_verification_failed" || error.code === "mfa_challenge_expired") {
    return "invalid_code";
  }
  if (error.code === "mfa_factor_not_found" && mode === "setup") return "replaced";
  return "unexpected";
}

/** A unique friendly name per setup attempt (Supabase refuses two factors with the same name). */
export function setupFriendlyName(brandName: string, now: Date): string {
  return `${brandName} admin ${now.toISOString()}`;
}

/**
 * The enroll response's QR code as an image source. Supabase returns the SVG markup behind a
 * `data:image/svg+xml;utf-8,` prefix without encoding it; we encode it so it is always a valid URL.
 * It is only ever used as an `<img>` source, never inserted as HTML (rule 11).
 */
export function qrImageSource(qrCode: string): string {
  const svg = qrCode.replace(/^data:image\/svg\+xml;[^,]*,/, "");
  // Supabase's SVG starts with an XML declaration and a generator comment.
  const body = svg.replace(/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/, "");
  if (!body.startsWith("<svg")) throw new Error("Unexpected QR code format.");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
