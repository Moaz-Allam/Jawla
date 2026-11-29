"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { dbErrorCode } from "@/lib/db/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { verifyPassword } from "@/lib/supabase/verify-password";
import { firstIssueCode, passwordChangeSchema, profileSchema } from "./schemas";
import { requireStaff } from "./session";

// Staff self service actions (spec 0002 API surface). Each checks the caller's active staff row in
// the database first (AC-18).

const localeSchema = z.enum(routing.locales).catch(routing.defaultLocale);

export async function signOut(formData: FormData): Promise<void> {
  const locale = localeSchema.parse(formData.get("locale"));
  const supabase = await createClient();
  // A banned user's sign out call may be refused by Auth; the local session is cleared either way.
  await supabase.auth.signOut({ scope: "local" });
  redirect({ href: "/login", locale });
}

/** AC-8: needs the current password; clears the "must change password" mark afterwards. */
export async function changeOwnPassword(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ wasForced: boolean }>> {
  // Spec 0011 AC-2: an admin with no authenticator yet may replace a temporary password first.
  const guard = await requireStaff({
    allowMustChangePassword: true,
    allowBeforeTwoStepSetup: true,
  });
  if (!guard.ok) return guard;

  const parsed = passwordChangeSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { currentPassword, newPassword } = parsed.data;
  if (currentPassword === newPassword) return fail("same_as_current");

  const check = await verifyPassword(guard.staff.email, currentPassword);
  if (check === "wrong") return fail("wrong_current_password");
  if (check === "rate_limited") return fail("rate_limited");

  const { error } = await guard.supabase.auth.updateUser({ password: newPassword });
  if (error) {
    if (error.code === "same_password") return fail("same_as_current");
    if (error.code === "weak_password") return fail("weak_password");
    throw new Error(`Password update failed (${error.code ?? error.status ?? "unknown"}).`);
  }

  // Only the secret key may clear the mark (the database guard refuses everyone else).
  const { error: markError } = await createAdminClient()
    .from("staff_members")
    .update({ must_change_password: false })
    .eq("user_id", guard.staff.userId);
  if (markError) throw new Error(`Clearing the password mark failed (${markError.code}).`);

  revalidatePath("/", "layout");
  return ok({ wasForced: guard.staff.mustChangePassword });
}

/** Own display name and phone only (the database guard enforces the same). */
export async function updateOwnProfile(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireStaff({ allowBeforeTwoStepSetup: true });
  if (!guard.ok) return guard;

  const parsed = profileSchema.safeParse({
    displayName: formData.get("displayName") ?? "",
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { error } = await guard.supabase
    .from("staff_members")
    .update({ display_name: parsed.data.displayName, phone: parsed.data.phone })
    .eq("user_id", guard.staff.userId);
  if (error) {
    const code = dbErrorCode(error);
    if (code) return fail(code);
    throw new Error(`Profile update failed (${error.code}).`);
  }

  revalidatePath("/", "layout");
  return ok(undefined);
}
