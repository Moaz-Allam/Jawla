"use server";

import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireAdmin } from "./session";
import { recordTwoStepEnrolled } from "./two-step-audit";

// Spec 0011 AC-7: the setup page calls this right after the authenticator is verified (the session
// is then aal2, so requireAdmin passes). Checks the caller's staff row first, like every staff action.

export async function recordTwoStepSetup(): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  return (await recordTwoStepEnrolled(guard.supabase)) ? ok(undefined) : fail("unexpected");
}
