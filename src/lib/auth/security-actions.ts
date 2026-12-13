"use server";

import type { AppLocale } from "@/i18n/routing";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { logger } from "@/lib/observability/logger";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "./session";
import { notifySecurityChange } from "./staff-mail";
import { isSixDigitCode, mapTwoStepError, normalizeCode } from "./two-step";

function pageLocale(value: unknown): AppLocale {
  return value === "ar" ? "ar" : "en";
}

// Spec 0023 AC-7, AC-8, AC-10: the staff security settings. Each checks the caller's staff row first
// (requireStaff), then calls one database function with the staff member's own session, which checks
// aal2 and the authenticator again and writes the audit entry in the same transaction (rule 7).

function refused(code: string | undefined): string {
  return code === "42501" ? "two_step_required" : "unexpected";
}

/** AC-8: 10 new recovery codes, shown once; older ones stop working. */
export async function createRecoveryCodes(
  locale?: unknown,
): Promise<ActionResult<{ codes: string[] }>> {
  const guard = await requireStaff();
  if (!guard.ok) return guard;
  if (!guard.staff.hasVerifiedFactor) return fail("two_step_required");
  // AC-12 (security review): replacing codes that still work is news to the login; the first codes
  // right after setup are not (the setup itself sent an email).
  const { data: before } = await guard.supabase.schema("api").rpc("recovery_codes_left");
  const { data, error } = await guard.supabase.schema("api").rpc("create_recovery_codes");
  if (error) {
    logger.warn("Creating recovery codes failed", { code: error.code ?? "unknown" });
    return fail(refused(error.code));
  }
  if ((before ?? 0) > 0) {
    notifySecurityChange({
      email: guard.staff.email,
      userId: guard.staff.userId,
      change: "recovery_codes_replaced",
      locale: pageLocale(locale),
    });
  }
  return ok({ codes: (data ?? []).map(formatRecoveryCode) });
}

/** "abcde-fghjk": easier to read and type; the dash is ignored when used. */
function formatRecoveryCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/**
 * AC-8: on the code page, at aal1 (the staff member has the password but not the authenticator).
 * A right code removes the authenticator; the page then goes to setup (admins) or the portal.
 */
export async function spendRecoveryCode(
  code: unknown,
  locale?: unknown,
): Promise<{ ok: true } | { ok: false; code: "wrong" | "rate_limited" | "unexpected" }> {
  const value = typeof code === "string" ? code.slice(0, 64) : "";
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("use_recovery_code", { p_code: value });
  if (error) {
    logger.warn("Using a recovery code failed", { code: error.code ?? "unknown" });
    return { ok: false, code: "unexpected" };
  }
  if (data === "ok") {
    const { data: claims } = await supabase.auth.getClaims();
    const email = claims?.claims.email;
    const userId = claims?.claims.sub;
    if (typeof email === "string" && typeof userId === "string") {
      notifySecurityChange({
        email,
        userId,
        change: "recovery_code_used",
        locale: pageLocale(locale),
      });
    }
    return { ok: true };
  }
  if (data === "rate_limited") return { ok: false, code: "rate_limited" };
  return { ok: false, code: "wrong" };
}

/**
 * AC-7: agencies only (admins keep two step login). It takes a code from the authenticator (spec 0023
 * follow up, 2026-12-13): verifying it gives the session a fresh code time, and the database refuses
 * to turn two step sign in off without a code entered in the last 5 minutes, so a session left open
 * on a shared or stolen device cannot do it.
 */
export async function turnOffTwoStep(code: unknown, locale?: unknown): Promise<ActionResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const typed = normalizeCode(typeof code === "string" ? code.slice(0, 32) : "");
  if (!isSixDigitCode(typed)) return fail("invalid_code");

  const { data: factors, error: listError } = await guard.supabase.auth.mfa.listFactors();
  if (listError) return fail(codeProblem(listError));
  const factorId = factors.totp.find((factor) => factor.status === "verified")?.id;
  if (!factorId) return fail("two_step_required");
  const { error: verifyError } = await guard.supabase.auth.mfa.challengeAndVerify({
    factorId,
    code: typed,
  });
  if (verifyError) return fail(codeProblem(verifyError));

  const { error } = await guard.supabase.schema("api").rpc("turn_off_two_step");
  if (error) {
    logger.warn("Turning two step login off failed", { code: error.code ?? "unknown" });
    return fail(refused(error.code));
  }
  notifySecurityChange({
    email: guard.staff.email,
    userId: guard.staff.userId,
    change: "two_step_off",
    locale: pageLocale(locale),
  });
  return ok(undefined);
}

/** A refused authenticator code, as the settings page words it. */
function codeProblem(error: { code?: string; status?: number; name?: string }): string {
  const problem = mapTwoStepError(error, "code");
  return problem === "invalid_code" || problem === "rate_limited" || problem === "signed_out"
    ? problem
    : "unexpected";
}

/** AC-10: ends every other session of the caller. */
export async function signOutOtherSessions(): Promise<ActionResult<{ ended: number }>> {
  const guard = await requireStaff();
  if (!guard.ok) return guard;
  const { data, error } = await guard.supabase.schema("api").rpc("end_my_other_sessions");
  if (error) {
    logger.warn("Ending other sessions failed", { code: error.code ?? "unknown" });
    return fail(refused(error.code));
  }
  return ok({ ended: data ?? 0 });
}
