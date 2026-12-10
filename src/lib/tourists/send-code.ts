import "server-only";
import { createHash, createHmac } from "node:crypto";
import type { AppLocale } from "@/i18n/routing";
import { appHmacSecret } from "@/lib/bookings/tokens";
import { sendEmail, touristSignInEmail } from "@/lib/email";
import { appOrigin, localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { accountLocaleOf } from "./account";
import { signInLinkToken } from "./sign-in";

// The work behind "Send code" (spec 0012 AC-3, AC-4), run in `after()` so the answer and its timing
// never depend on the email. Uses the secret key through `src/lib/supabase/admin.ts` (rule 4) and
// sends through `src/lib/email/` (rule 4). Errors are thrown with codes only, never the email.

/** AC-9: the per email limit key holds no plain email (`HMAC-SHA256(APP_HMAC_SECRET, …)`, hex). */
export function touristEmailHash(email: string, secret: string = appHmacSecret()): string {
  return createHmac("sha256", secret).update(`tourist-email:v1:${email}`).digest("hex");
}

/** AC-4: `tourist-sign-in:<user id>:<first 16 hex of sha256(hashed token)>`. */
export function touristSignInKey(userId: string, hashedToken: string): string {
  const digest = createHash("sha256").update(hashedToken).digest("hex").slice(0, 16);
  return `tourist-sign-in:${userId}:${digest}`;
}

/** AC-4: the email's button: our own origin, never the request's host. */
export function touristSignInUrl(locale: AppLocale, hashedToken: string): string {
  return `${appOrigin()}${localePath(locale, "/bookings/sign-in")}?token=${encodeURIComponent(hashedToken)}`;
}

export type SendCodeOutcome = "staff" | "not_tourist" | "sent" | "skipped";

/** How recent an unmarked user from `generateLink` must be to count as one it just made (I2). */
const JUST_MADE_MS = 60_000;

/** A tourist's fresh sign in: the 8 digit code and the link token Supabase Auth just made. */
export type TouristSignIn = {
  outcome: "ready";
  user: { id: string; user_metadata: unknown };
  code: string;
  hashedToken: string;
};

/**
 * Staff emails get nothing (AC-3); otherwise the tourist user is created (an existing one is fine)
 * and Supabase Auth makes the code and link (`generateLink`, which sends nothing itself, AC-0), but
 * only for a user that carries the tourist mark. An existing auth user without the mark (for example
 * a removed staff login) gets nothing, and no code is even made for them. Shared by "Send code" and
 * the confirmation email's sign in link (spec 0020 AC-3).
 */
export async function prepareTouristSignIn(
  email: string,
  locale: AppLocale,
): Promise<TouristSignIn | { outcome: "staff" | "not_tourist" }> {
  const admin = createAdminClient();

  const { data: staff, error: staffError } = await admin
    .from("staff_members")
    .select("user_id")
    .eq("email", email)
    .maybeSingle();
  if (staffError) throw new Error(`Tourist sign in: staff check failed (${staffError.code}).`);
  if (staff) return { outcome: "staff" };

  const created = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
    // `tourist_email` pins the address this sign up proves; the database matches bookings only
    // while the account's email is still that one (security review H1).
    app_metadata: { account: "tourist", tourist_email: email },
    user_metadata: { locale },
  });
  if (created.error) {
    if (created.error.code !== "email_exists") {
      throw new Error(
        `Tourist sign in: creating the user failed (${created.error.code ?? "unknown"}).`,
      );
    }
    // `generateLink` would create a user for an unknown email, so it runs only for a known tourist.
    const { data: tourist, error } = await admin
      .schema("api")
      .rpc("is_tourist_email", { p_email: email });
    if (error) throw new Error(`Tourist sign in: tourist check failed (${error.code}).`);
    if (!tourist) return { outcome: "not_tourist" };
  }

  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) {
    throw new Error(`Tourist sign in: making the code failed (${link.error.code ?? "unknown"}).`);
  }
  const user = link.data.user;
  if (user?.app_metadata?.account !== "tourist") {
    // Security review I2: if the daily purge removed the unconfirmed tourist between the checks
    // above and `generateLink`, Supabase Auth just made a plain user for the email. The purge never
    // removes an unmarked user, so it would block this email for good: delete it now. An older or
    // confirmed user (a removed staff login) is left alone.
    if (user && !user.email_confirmed_at && !user.last_sign_in_at) {
      const age = Date.now() - Date.parse(user.created_at);
      if (age >= -JUST_MADE_MS && age <= JUST_MADE_MS) {
        const removed = await admin.auth.admin.deleteUser(user.id);
        if (removed.error) {
          throw new Error(
            `Tourist sign in: removing a stray user failed (${removed.error.code ?? "unknown"}).`,
          );
        }
      }
    }
    return { outcome: "not_tourist" };
  }
  const code = link.data.properties.email_otp;
  const hashedToken = signInLinkToken(link.data.properties.hashed_token);
  if (!/^\d{8}$/.test(code) || !hashedToken) {
    throw new Error("Tourist sign in: Supabase Auth returned an unexpected code or link.");
  }
  return { outcome: "ready", user, code, hashedToken };
}

/** "Send code": the sign in email goes out only for a tourist (see `prepareTouristSignIn`). */
export async function sendTouristCode(email: string, locale: AppLocale): Promise<SendCodeOutcome> {
  const prepared = await prepareTouristSignIn(email, locale);
  if (prepared.outcome !== "ready") return prepared.outcome;
  const { user, code, hashedToken } = prepared;

  // Spec 0016 AC-6: the account's email language (Settings); a new account took the page's.
  const emailLocale = accountLocaleOf(user.user_metadata) ?? locale;
  const result = await sendEmail({
    to: email,
    email: touristSignInEmail({
      locale: emailLocale,
      code,
      signInUrl: touristSignInUrl(emailLocale, hashedToken),
    }),
    idempotencyKey: touristSignInKey(user.id, hashedToken),
    kind: "tourist_sign_in",
  });
  return result.status;
}
