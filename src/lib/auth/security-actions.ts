"use server";

import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { logger } from "@/lib/observability/logger";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "./session";

// Spec 0023 AC-7, AC-8, AC-10: the staff security settings. Each checks the caller's staff row first
// (requireStaff), then calls one database function with the staff member's own session, which checks
// aal2 and the authenticator again and writes the audit entry in the same transaction (rule 7).

function refused(code: string | undefined): string {
  return code === "42501" ? "two_step_required" : "unexpected";
}

/** AC-8: 10 new recovery codes, shown once; older ones stop working. */
export async function createRecoveryCodes(): Promise<ActionResult<{ codes: string[] }>> {
  const guard = await requireStaff();
  if (!guard.ok) return guard;
  if (!guard.staff.hasVerifiedFactor) return fail("two_step_required");
  const { data, error } = await guard.supabase.schema("api").rpc("create_recovery_codes");
  if (error) {
    logger.warn("Creating recovery codes failed", { code: error.code ?? "unknown" });
    return fail(refused(error.code));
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
): Promise<{ ok: true } | { ok: false; code: "wrong" | "rate_limited" | "unexpected" }> {
  const value = typeof code === "string" ? code.slice(0, 64) : "";
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("use_recovery_code", { p_code: value });
  if (error) {
    logger.warn("Using a recovery code failed", { code: error.code ?? "unknown" });
    return { ok: false, code: "unexpected" };
  }
  if (data === "ok") return { ok: true };
  if (data === "rate_limited") return { ok: false, code: "rate_limited" };
  return { ok: false, code: "wrong" };
}

/** AC-7: agencies only (admins keep two step login). */
export async function turnOffTwoStep(): Promise<ActionResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const { error } = await guard.supabase.schema("api").rpc("turn_off_two_step");
  if (error) {
    logger.warn("Turning two step login off failed", { code: error.code ?? "unknown" });
    return fail(refused(error.code));
  }
  return ok(undefined);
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
