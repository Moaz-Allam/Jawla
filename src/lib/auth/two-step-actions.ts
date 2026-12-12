"use server";

import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireStaff } from "./session";
import { notifySecurityChange } from "./staff-mail";
import { recordTwoStepEnrolled } from "./two-step-audit";

// Spec 0011 AC-7, spec 0023 AC-7: the setup page calls this right after the authenticator is
// verified (the session is then aal2). Checks the caller's staff row first, like every staff action.

export async function recordTwoStepSetup(locale?: unknown): Promise<ActionResult> {
  const guard = await requireStaff();
  if (!guard.ok) return guard;
  if (!(await recordTwoStepEnrolled(guard.supabase))) return fail("unexpected");
  // Spec 0023 AC-12 (security review): an authenticator added to the login is news to it.
  notifySecurityChange({
    email: guard.staff.email,
    userId: guard.staff.userId,
    change: "two_step_on",
    locale: locale === "ar" ? "ar" : "en",
  });
  return ok(undefined);
}
