"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { isTouristClaims } from "@/lib/auth/claims";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit, rateLimitRetryAfter, retryMinutes } from "@/lib/bookings/rate-limit";
import { TOURIST_SIGN_IN_ACTION, verifyTurnstile } from "@/lib/bookings/turnstile";
import { setCurrencyCookie } from "@/lib/fx/cookie";
import { safeNextPath } from "@/lib/fx/return-path";
import { raiseAlert } from "@/lib/observability/alerts";
import { localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { savedCurrencyOf } from "./account";
import { isAccountOnlyPath } from "./paths";
import { sendTouristCode, touristEmailHash } from "./send-code";
import { normalizeTouristEmail } from "./sign-in";

// Tourist sign in actions (spec 0012 AC-3, AC-5, AC-9, AC-12, AC-15). Each catches its own errors and
// reports them with a stage and an error code only: never the email, the code, or a token (rule 3).

export type TouristCodeResult =
  | { ok: true }
  | {
      ok: false;
      code: "invalid_email" | "bot_check_failed" | "rate_limited" | "busy" | "unavailable";
      minutes?: number;
    };

function locale(value: unknown): AppLocale {
  return value === "ar" ? "ar" : "en";
}

function report(stage: string, error: unknown) {
  // The message of our own errors carries codes only; scrubPii (in raiseAlert) redacts anything that
  // looks like an email or phone number in case a library's message ever does.
  raiseAlert(
    "Tourist sign in failed",
    { stage, error: error instanceof Error ? error.message : "unknown" },
    "error",
  );
}

const GLOBAL_HOUR = "tsign:global:hour";
const GLOBAL_DAY = "tsign:global:day";
const DAY_MINUTES = 24 * 60;

/**
 * AC-9b (owner, 2026-12-06): sign in emails for everyone together, so a bot that beats Turnstile
 * from many addresses cannot use up the Resend quota that booking emails need. The hour is checked
 * first, so the requests it refuses never spend the day. Past `warnAt` in a day the team is warned
 * (read without counting again); at either cap, an error alert.
 */
async function withinGlobalCap(supabase: ReturnType<typeof createAdminClient>): Promise<boolean> {
  const { hour, day, warnAt } = platform.touristSignIn.cap;
  const byHour = await consumeRateLimit(supabase, GLOBAL_HOUR, {
    attempts: hour,
    windowMinutes: 60,
  });
  if (!byHour.ok) {
    raiseAlert("Tourist sign in cap reached", { scope: "hour" }, "error");
    return false;
  }
  const byDay = await consumeRateLimit(supabase, GLOBAL_DAY, {
    attempts: day,
    windowMinutes: DAY_MINUTES,
  });
  if (!byDay.ok) {
    raiseAlert("Tourist sign in cap reached", { scope: "day" }, "error");
    return false;
  }
  const warn = await rateLimitRetryAfter(supabase, GLOBAL_DAY, {
    attempts: warnAt,
    windowMinutes: DAY_MINUTES,
  });
  if (!warn.ok) {
    raiseAlert("Tourist sign in emails past the warning level", { warnAt, cap: day }, "warning");
  }
  return true;
}

async function sleepUntil(deadline: number) {
  const wait = deadline - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

/**
 * "Send code" (AC-2, AC-3, AC-9): Turnstile (action `tourist_sign_in`), the email's shape, the per
 * address and per email limits, then the global cap (AC-9b: `busy` for every email while it holds,
 * so it says nothing about any one). Past those, the answer is the same generic one for every email,
 * given exactly `platform.touristSignIn.answerMs` after the request began; the staff check, user,
 * code, and email happen afterwards in `after()`, so neither the answer nor its time says whether
 * the email has an account, a booking, or a staff login.
 */
export async function requestTouristCode(input: {
  email: unknown;
  turnstileToken: unknown;
  locale: unknown;
}): Promise<TouristCodeResult> {
  const startedAt = Date.now();
  try {
    const email = normalizeTouristEmail(input?.email);
    if (!email) return { ok: false, code: "invalid_email" };
    const token = typeof input?.turnstileToken === "string" ? input.turnstileToken : "";

    const address = rawClientAddress(await headers());
    if (!(await verifyTurnstile({ token, remoteIp: address, action: TOURIST_SIGN_IN_ACTION }))) {
      return { ok: false, code: "bot_check_failed" };
    }

    // These answers depend only on the caller's own attempts, so they are not padded (AC-9).
    const supabase = createAdminClient();
    const { ip, email: perEmail, windowMinutes } = platform.touristSignIn.request;
    const byAddress = await consumeRateLimit(
      supabase,
      `tsign:ip:${clientHash(addressKey(address))}`,
      { attempts: ip, windowMinutes },
    );
    if (!byAddress.ok) {
      raiseAlert("Tourist sign in limit reached", { scope: "address" }, "warning");
      return {
        ok: false,
        code: "rate_limited",
        minutes: retryMinutes(byAddress.retryAfterSeconds),
      };
    }
    const byEmail = await consumeRateLimit(supabase, `tsign:email:${touristEmailHash(email)}`, {
      attempts: perEmail,
      windowMinutes,
    });
    if (!byEmail.ok) {
      raiseAlert("Tourist sign in limit reached", { scope: "email" }, "warning");
      return { ok: false, code: "rate_limited", minutes: retryMinutes(byEmail.retryAfterSeconds) };
    }
    if (!(await withinGlobalCap(supabase))) return { ok: false, code: "busy" };

    const pageLocale = locale(input?.locale);
    after(async () => {
      try {
        await sendTouristCode(email, pageLocale);
      } catch (error) {
        report("send", error);
      }
    });
    await sleepUntil(startedAt + platform.touristSignIn.answerMs);
    return { ok: true };
  } catch (error) {
    report("request", error);
    return { ok: false, code: "unavailable" };
  }
}

/**
 * AC-5, AC-6: called right after the browser's `verifyOtp` set the session cookies. Only a session
 * whose signed claims carry the tourist mark stays; any other (a staff or unmarked user who got a
 * code from Supabase directly) is signed out at once, in this browser only. A kept session's saved
 * display currency becomes this browser's (spec 0016 AC-7; the fresh token carries the account's
 * `user_metadata`), unless `deferCurrency`: setting a cookie re-renders the page, and the sign in
 * page sends a signed in tourist on to `next`, so its optional password step (spec 0036) sets the
 * currency with `applySavedTouristCurrency` when it leaves.
 */
export async function confirmTouristSession(options?: {
  deferCurrency?: boolean;
}): Promise<{ ok: true } | { ok: false; code: "invalid_code" }> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims.sub) return { ok: false, code: "invalid_code" };
    if (!isTouristClaims(data.claims)) {
      await supabase.auth.signOut({ scope: "local" });
      return { ok: false, code: "invalid_code" };
    }
    if (options?.deferCurrency !== true) {
      const saved = savedCurrencyOf(data.claims.user_metadata);
      if (saved) await setCurrencyCookie(saved);
    }
    return { ok: true };
  } catch (error) {
    report("confirm", error);
    return { ok: false, code: "invalid_code" };
  }
}

/**
 * Spec 0036: the deferred half of `confirmTouristSession`, when the sign in page's password step is
 * left (saved or skipped). A tourist session's saved display currency becomes this browser's; any
 * other session, or none, changes nothing. Best effort: a failure is reported and the page goes on.
 */
export async function applySavedTouristCurrency(): Promise<void> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims.sub || !isTouristClaims(data.claims)) return;
    const saved = savedCurrencyOf(data.claims.user_metadata);
    if (saved) await setCurrencyCookie(saved);
  } catch (error) {
    report("currency", error);
  }
}

/**
 * AC-12, spec 0016 AC-2: "Sign out" (in the account menu) ends this browser's tourist session and
 * returns to the page it was pressed on (`returnTo`, same-site only), or home from a page only a
 * tourist can use. It never signs a staff session out.
 */
export async function signOutTourist(formData: FormData): Promise<void> {
  const target = locale(formData.get("locale"));
  const home = localePath(target, "/");
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (data?.claims.sub && isTouristClaims(data.claims)) {
      await supabase.auth.signOut({ scope: "local" });
    }
  } catch (error) {
    report("sign_out", error);
  }
  const back = safeNextPath(formData.get("returnTo"), home);
  redirect(isAccountOnlyPath(back) ? home : back);
}
