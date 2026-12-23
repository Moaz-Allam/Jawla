"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { isTouristClaims } from "@/lib/auth/claims";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit, rateLimitRetryAfter, retryMinutes } from "@/lib/bookings/rate-limit";
import { TOURIST_PASSWORD_SIGN_IN_ACTION, verifyTurnstile } from "@/lib/bookings/turnstile";
import { setCurrencyCookie } from "@/lib/fx/cookie";
import { raiseAlert } from "@/lib/observability/alerts";
import { localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import { savedCurrencyOf } from "./account";
import { clearAuthCookies } from "./auth-cookies";
import { hasPasswordMark, hasRecentCodeSignIn, isAcceptablePassword } from "./password";
import { signInPath } from "./paths";
import { touristEmailHash } from "./send-code";
import { normalizeTouristEmail } from "./sign-in";

// Tourist passwords (spec 0029 part B): signing in with one, and adding, changing, or removing it in
// Settings. The emailed code stays the main way in and the only way back in, so there is no "forgot
// password" email. Errors are reported with a stage and a code only: never the email or the password.

const LIMITS = platform.touristPassword;

export type PasswordSignInResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "invalid_credentials"
        | "locked"
        | "bot_check_failed"
        | "rate_limited"
        | "verify_limited"
        | "unavailable";
      minutes?: number;
    };

export type PasswordChangeState =
  | { ok: true; change: "added" | "changed" }
  | {
      ok: false;
      code: "weak_password" | "mismatch" | "code_needed" | "rate_limited" | "unavailable";
      minutes?: number;
    }
  | null;

function report(stage: string, error: unknown) {
  raiseAlert(
    "Tourist password step failed",
    { stage, error: error instanceof Error ? error.message : "unknown" },
    "error",
  );
}

type AdminClient = ReturnType<typeof createAdminClient>;

/** The two lock counters of one email: from one address, and from all addresses together. */
function lockKeys(email: string, address: string) {
  const emailHash = touristEmailHash(email);
  const { windowMinutes } = LIMITS.signIn;
  return [
    {
      key: `tpwd:fail:${emailHash}:${clientHash(addressKey(address))}`,
      limit: { attempts: LIMITS.signIn.failuresPerEmail, windowMinutes },
    },
    {
      key: `tpwd:failall:${emailHash}`,
      limit: { attempts: LIMITS.signIn.failuresAllAddresses, windowMinutes },
    },
  ];
}

/** Minutes until password sign in opens again for this email, or null when it is open. */
async function lockedFor(
  admin: AdminClient,
  locks: ReturnType<typeof lockKeys>,
): Promise<number | null> {
  let seconds = 0;
  for (const { key, limit } of locks) {
    const state = await rateLimitRetryAfter(admin, key, limit);
    if (!state.ok) seconds = Math.max(seconds, state.retryAfterSeconds);
  }
  return seconds > 0 ? retryMinutes(seconds) : null;
}

/** Checks the password without touching this browser's cookies; null unless it is a tourist's own. */
async function checkPassword(admin: AdminClient, email: string, password: string) {
  // Only a tourist's email ever reaches Supabase Auth from here, so this form cannot be used to guess
  // staff passwords around the staff lock (spec 0023).
  const { data: tourist, error } = await admin
    .schema("api")
    .rpc("is_tourist_email", { p_email: email });
  if (error) throw new Error(`Tourist check failed (${error.code}).`);
  if (!tourist) return { ok: false as const, limited: false };

  const auth = createPublicClient().auth;
  const signedIn = await auth.signInWithPassword({ email, password });
  if (signedIn.error) {
    if (signedIn.error.status === 429) return { ok: false as const, limited: true };
    if (signedIn.error.name === "AuthRetryableFetchError" || !signedIn.error.code) {
      throw new Error("Supabase Auth could not be reached.");
    }
    return { ok: false as const, limited: false };
  }
  const { session, user } = signedIn.data;
  // A password someone set through Supabase directly has no mark (AC-B5): refused, and ended.
  if (user.app_metadata?.account !== "tourist" || !hasPasswordMark(user.app_metadata)) {
    await auth.signOut({ scope: "local" });
    return { ok: false as const, limited: false };
  }
  return { ok: true as const, session, user };
}

/**
 * AC-B1, AC-B2: signs in with an email and a password. Turnstile first, then the per address limit
 * and the lock. An unknown email, a staff email, an account with no password, and a wrong password
 * all get the same answer after the same time, and all count toward the lock.
 */
export async function signInTouristWithPassword(input: {
  email: unknown;
  password: unknown;
  turnstileToken: unknown;
}): Promise<PasswordSignInResult> {
  const startedAt = Date.now();
  let stage = "check";
  try {
    const email = normalizeTouristEmail(input?.email);
    const password = typeof input?.password === "string" ? input.password : "";
    if (!email || password.length === 0 || password.length > 200) {
      return { ok: false, code: "invalid_credentials" };
    }

    stage = "bot_check";
    const address = rawClientAddress(await headers());
    const token = typeof input?.turnstileToken === "string" ? input.turnstileToken : "";
    if (
      !(await verifyTurnstile({
        token,
        remoteIp: address,
        action: TOURIST_PASSWORD_SIGN_IN_ACTION,
      }))
    ) {
      return { ok: false, code: "bot_check_failed" };
    }

    stage = "limits";
    const admin = createAdminClient();
    const byAddress = await consumeRateLimit(admin, `tpwd:ip:${clientHash(addressKey(address))}`, {
      attempts: LIMITS.signIn.perAddress,
      windowMinutes: LIMITS.signIn.windowMinutes,
    });
    if (!byAddress.ok) {
      raiseAlert("Tourist password limit reached", { scope: "address" }, "warning");
      return {
        ok: false,
        code: "rate_limited",
        minutes: retryMinutes(byAddress.retryAfterSeconds),
      };
    }
    const locks = lockKeys(email, address);
    const locked = await lockedFor(admin, locks);
    if (locked !== null) return { ok: false, code: "locked", minutes: locked };

    stage = "sign_in";
    const checked = await checkPassword(admin, email, password);
    if (!checked.ok) {
      if (checked.limited) return { ok: false, code: "verify_limited" };
      stage = "count";
      for (const lock of locks) await consumeRateLimit(admin, lock.key, lock.limit);
      const minutes = await lockedFor(admin, locks);
      const wait = startedAt + LIMITS.signIn.failureAnswerMs - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      return minutes === null
        ? { ok: false, code: "invalid_credentials" }
        : { ok: false, code: "locked", minutes };
    }

    stage = "session";
    const { session, user } = checked;
    const { error } = await (await createClient()).auth.setSession(session);
    if (error) throw new Error(`Keeping the session failed (${error.code ?? "unknown"}).`);
    const saved = savedCurrencyOf(user.user_metadata);
    if (saved) await setCurrencyCookie(saved);
    return { ok: true };
  } catch (error) {
    report(stage, error);
    return { ok: false, code: "unavailable" };
  }
}

function pageLocale(formData: FormData): AppLocale {
  return formData.get("locale") === "ar" ? "ar" : "en";
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * The signed in tourist, read from Supabase Auth itself (so an ended session, or an account the
 * database no longer counts, is refused), and whether they typed an emailed code recently (AC-B3).
 */
async function touristForChange(locale: AppLocale) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const signIn = signInPath(locale, localePath(locale, "/account"));
  if (!data?.claims.sub || !isTouristClaims(data.claims)) redirect(signIn);
  const [{ data: current }, { data: email, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.schema("api").rpc("my_tourist_email"),
  ]);
  if (error) throw new Error(`Reading the tourist failed (${error.code ?? "unknown"}).`);
  if (!current.user || !email) redirect(signIn);
  return {
    supabase,
    email,
    userId: current.user.id,
    hasPassword: hasPasswordMark(current.user.app_metadata),
    recent: hasRecentCodeSignIn(data.claims, LIMITS.codeMinutes),
  };
}

/** `redirect` works by throwing: let it through every catch below. */
function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    String((error as { digest?: unknown }).digest ?? "").startsWith("NEXT_REDIRECT")
  );
}

/** Rule 7: the audit entry, tried twice; the password is already changed, so a failure only alerts. */
async function record(admin: AdminClient, userId: string, change: "added" | "changed" | "removed") {
  for (let attempt = 0; ; attempt++) {
    const { error } = await admin
      .schema("api")
      .rpc("record_tourist_password", { p_user_id: userId, p_change: change });
    if (!error) return;
    if (attempt === 1) {
      report("record", new Error(`The audit entry is missing (${error.code ?? "unknown"}).`));
      return;
    }
  }
}

async function withinChangeLimit(admin: AdminClient, userId: string) {
  const limit = await consumeRateLimit(admin, `tpwd:change:${userId}`, LIMITS.change);
  return limit.ok ? null : retryMinutes(limit.retryAfterSeconds);
}

/**
 * AC-B3, AC-B4, AC-B6: adds or changes the password. Needs an emailed code typed in the last
 * `codeMinutes`, never the old password, so a forgotten one is changed the same way. Supabase Auth
 * ends every session of the account when its password changes; this browser is signed straight back
 * in with the new one.
 */
export async function saveTouristPassword(
  _previous: PasswordChangeState,
  formData: FormData,
): Promise<PasswordChangeState> {
  const locale = pageLocale(formData);
  let stage = "session";
  try {
    const tourist = await touristForChange(locale);
    if (!tourist.recent) return { ok: false, code: "code_needed" };
    const password = text(formData, "newPassword");
    if (!isAcceptablePassword(password, tourist.email)) return { ok: false, code: "weak_password" };
    if (text(formData, "confirmPassword") !== password) return { ok: false, code: "mismatch" };

    stage = "limits";
    const admin = createAdminClient();
    const minutes = await withinChangeLimit(admin, tourist.userId);
    if (minutes !== null) return { ok: false, code: "rate_limited", minutes };

    // One call sets the password and the mark, so neither exists without the other.
    stage = "password";
    const { error } = await admin.auth.admin.updateUserById(tourist.userId, {
      password,
      app_metadata: { password_set: true },
    });
    if (error) {
      if (error.code === "weak_password" || error.code === "validation_failed") {
        return { ok: false, code: "weak_password" };
      }
      throw new Error(`Setting the password failed (${error.code ?? "unknown"}).`);
    }
    const change = tourist.hasPassword ? "changed" : "added";
    await record(admin, tourist.userId, change);

    stage = "sign_in_again";
    const again = await createPublicClient().auth.signInWithPassword({
      email: tourist.email,
      password,
    });
    const kept = again.data.session
      ? await tourist.supabase.auth.setSession(again.data.session)
      : { error: again.error };
    if (kept.error) {
      // The password is saved; only this browser's new session failed.
      report(stage, new Error(kept.error.code ?? "unknown"));
      await clearAuthCookies();
      redirect(`${signInPath(locale)}?notice=password_saved`);
    }
    return { ok: true, change };
  } catch (error) {
    if (isRedirect(error)) throw error;
    report(stage, error);
    return { ok: false, code: "unavailable" };
  }
}

/**
 * AC-B7: back to codes only. Supabase Auth cannot hold "no password", so a long random one nobody
 * sees replaces it, and the mark goes, which alone already stops password sign in. Every session
 * ends, this one too, so the page goes to sign in.
 */
export async function removeTouristPassword(
  _previous: PasswordChangeState,
  formData: FormData,
): Promise<PasswordChangeState> {
  const locale = pageLocale(formData);
  let stage = "session";
  try {
    const tourist = await touristForChange(locale);
    if (!tourist.recent) return { ok: false, code: "code_needed" };
    if (tourist.hasPassword) {
      stage = "limits";
      const admin = createAdminClient();
      const minutes = await withinChangeLimit(admin, tourist.userId);
      if (minutes !== null) return { ok: false, code: "rate_limited", minutes };
      stage = "password";
      const { error } = await admin.auth.admin.updateUserById(tourist.userId, {
        password: randomBytes(48).toString("base64url"),
        app_metadata: { password_set: null },
      });
      if (error) throw new Error(`Removing the password failed (${error.code ?? "unknown"}).`);
      await record(admin, tourist.userId, "removed");
    }
    await clearAuthCookies();
    redirect(`${signInPath(locale)}?notice=password_removed`);
  } catch (error) {
    if (isRedirect(error)) throw error;
    report(stage, error);
    return { ok: false, code: "unavailable" };
  }
}
