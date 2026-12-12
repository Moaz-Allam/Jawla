"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit, retryMinutes } from "@/lib/bookings/rate-limit";
import {
  STAFF_PASSWORD_RESET_ACTION,
  STAFF_PASSWORD_SET_ACTION,
  verifyTurnstile,
} from "@/lib/bookings/turnstile";
import { staffResetEmail } from "@/lib/email";
import { raiseAlert } from "@/lib/observability/alerts";
import { appOrigin, localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { hasEffectiveAccess } from "./access";
import { PASSWORD_MAX, PASSWORD_MIN } from "./schemas";
import { normalizeStaffEmail, sleepUntil, staffEmailHash } from "./staff-email";
import { notifySecurityChange, sendStaffEmail } from "./staff-mail";

// Spec 0023 AC-4 to AC-6: "Forgot password?" for staff. The request answers the same way, after the
// same time, for every email; the work happens in `after()`. The reset sets the password with the
// secret key and ends every session; it never signs the browser in, so the authenticator still
// follows at the next sign in. Errors are reported with a stage and a code only (rule 3).

export type ResetRequestResult =
  | { ok: true }
  | {
      ok: false;
      code: "invalid_email" | "bot_check_failed" | "rate_limited" | "unavailable";
      minutes?: number;
    };

export type ResetResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "weak_password"
        | "mismatch"
        | "expired"
        | "bot_check_failed"
        | "rate_limited"
        | "unavailable";
      minutes?: number;
    };

function report(stage: string, error: unknown) {
  raiseAlert(
    "Staff password reset step failed",
    { stage, error: error instanceof Error ? error.message : "unknown" },
    "error",
  );
}

function pageLocale(value: unknown): AppLocale {
  return value === "ar" ? "ar" : "en";
}

const LIMITS = platform.staffPasswordReset;

export async function requestStaffReset(input: {
  email: unknown;
  turnstileToken: unknown;
  locale: unknown;
}): Promise<ResetRequestResult> {
  const startedAt = Date.now();
  try {
    const email = normalizeStaffEmail(input?.email);
    if (!email) return { ok: false, code: "invalid_email" };
    const token = typeof input?.turnstileToken === "string" ? input.turnstileToken : "";
    const address = rawClientAddress(await headers());
    if (
      !(await verifyTurnstile({ token, remoteIp: address, action: STAFF_PASSWORD_RESET_ACTION }))
    ) {
      return { ok: false, code: "bot_check_failed" };
    }

    // These answers depend only on the caller's own attempts (as for tourists, spec 0012 AC-9).
    const admin = createAdminClient();
    const window = { windowMinutes: LIMITS.windowMinutes };
    const byAddress = await consumeRateLimit(
      admin,
      `sreset:ip:${clientHash(addressKey(address))}`,
      {
        attempts: LIMITS.perAddress,
        ...window,
      },
    );
    if (!byAddress.ok) {
      return {
        ok: false,
        code: "rate_limited",
        minutes: retryMinutes(byAddress.retryAfterSeconds),
      };
    }
    const byEmail = await consumeRateLimit(admin, `sreset:email:${staffEmailHash(email)}`, {
      attempts: LIMITS.perEmail,
      ...window,
    });
    if (!byEmail.ok) {
      return { ok: false, code: "rate_limited", minutes: retryMinutes(byEmail.retryAfterSeconds) };
    }

    const locale = pageLocale(input?.locale);
    after(async () => {
      try {
        await sendResetLink(email, locale);
      } catch (error) {
        report("send", error);
      }
    });
    await sleepUntil(startedAt + LIMITS.answerMs);
    return { ok: true };
  } catch (error) {
    report("request", error);
    return { ok: false, code: "unavailable" };
  }
}

/** Only an active staff login gets a link; a tourist, unknown, or disabled email gets nothing. */
async function sendResetLink(email: string, locale: AppLocale) {
  const admin = createAdminClient();
  const { data: staff, error } = await admin
    .from("staff_members")
    .select("user_id, role, disabled_at, agency:agencies(disabled_at)")
    .eq("email", email)
    .maybeSingle();
  if (error) throw new Error(`Staff lookup failed (${error.code}).`);
  if (!staff || !hasEffectiveAccess(staff)) return;

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "recovery",
    email,
  });
  if (linkError) throw new Error(`Making the reset link failed (${linkError.code ?? "unknown"}).`);
  const hashed = link.properties.hashed_token;
  const digest = createHash("sha256").update(hashed).digest("hex").slice(0, 16);
  // The token rides in the fragment: it never reaches a server log (AC-5).
  const resetUrl = `${appOrigin()}${localePath(locale, "/login/reset")}#token=${hashed}`;
  await sendStaffEmail(
    admin,
    {
      to: email,
      email: staffResetEmail({ locale, resetUrl, minutes: LIMITS.linkMinutes }),
      idempotencyKey: `staff-reset:${staff.user_id}:${digest}`,
      kind: "staff_password_reset",
    },
    "resetLinks",
  );
}

const TOKEN_PATTERN = /^[0-9a-f]{20,128}$/i;

export async function resetStaffPassword(input: {
  token: unknown;
  password: unknown;
  confirm: unknown;
  turnstileToken?: unknown;
  locale?: unknown;
}): Promise<ResetResult> {
  let stage = "check";
  try {
    const password = typeof input?.password === "string" ? input.password : "";
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      return { ok: false, code: "weak_password" };
    }
    if (input?.confirm !== password) return { ok: false, code: "mismatch" };
    const token = typeof input?.token === "string" ? input.token.trim() : "";
    if (!TOKEN_PATTERN.test(token)) return { ok: false, code: "expired" };

    const address = rawClientAddress(await headers());
    // Security review: a bot check before any token reaches Supabase Auth, whose per address
    // limit on checking tokens is shared through this server with every other caller.
    stage = "bot_check";
    const botToken = typeof input?.turnstileToken === "string" ? input.turnstileToken : "";
    if (
      !(await verifyTurnstile({
        token: botToken,
        remoteIp: address,
        action: STAFF_PASSWORD_SET_ACTION,
      }))
    ) {
      return { ok: false, code: "bot_check_failed" };
    }

    stage = "check";
    const admin = createAdminClient();
    const byAddress = await consumeRateLimit(
      admin,
      `sreset:use:${clientHash(addressKey(address))}`,
      {
        attempts: LIMITS.perAddress,
        windowMinutes: LIMITS.windowMinutes,
      },
    );
    if (!byAddress.ok) {
      return {
        ok: false,
        code: "rate_limited",
        minutes: retryMinutes(byAddress.retryAfterSeconds),
      };
    }

    // Spending the token on a client that keeps no cookies: this browser is never signed in.
    stage = "verify";
    const { data, error } = await createPublicClient().auth.verifyOtp({
      token_hash: token,
      type: "recovery",
    });
    if (error || !data.user) return { ok: false, code: "expired" };
    const userId = data.user.id;

    stage = "staff";
    const { data: staff, error: staffError } = await admin
      .from("staff_members")
      .select("user_id, role, disabled_at, agency:agencies(disabled_at)")
      .eq("user_id", userId)
      .maybeSingle();
    if (staffError) throw new Error(`Staff lookup failed (${staffError.code}).`);
    if (!staff || !hasEffectiveAccess(staff)) return { ok: false, code: "expired" };

    stage = "password";
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password });
    if (updateError) {
      if (updateError.code === "weak_password") return { ok: false, code: "weak_password" };
      throw new Error(`Setting the password failed (${updateError.code ?? "unknown"}).`);
    }

    // The password is set: from here on the answer is ok. Ending the sessions and the audit entry
    // (one transaction) get a second try; if both fail, the alert asks the team to end them.
    stage = "record";
    let recordError: { code?: string } | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      ({ error: recordError } = await admin
        .schema("api")
        .rpc("record_password_reset", { p_user_id: userId }));
      if (!recordError) break;
    }
    if (recordError) {
      raiseAlert(
        "Staff password reset: sessions not ended, audit entry missing",
        // The login's id (never its email) so the team can end its sessions by hand.
        { stage, userId, error: recordError.code ?? "unknown" },
        "error",
      );
    }

    // A reset clears the sign in lock of the email, and tells the login.
    const email = normalizeStaffEmail(data.user.email);
    if (email) {
      stage = "unlock";
      const { error: clearError } = await admin
        .schema("api")
        .rpc("clear_staff_sign_in_lock", { p_email_hash: staffEmailHash(email) });
      if (clearError) report(stage, new Error(`Clearing the lock failed (${clearError.code}).`));
      notifySecurityChange({
        email,
        userId,
        change: "password_reset",
        locale: pageLocale(input?.locale),
      });
    }
    return { ok: true };
  } catch (error) {
    report(stage, error);
    return { ok: false, code: "unavailable" };
  }
}
