"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { syncAccessBans } from "@/lib/auth/access-sync";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin, requireListingEditor } from "@/lib/auth/session";
import { normalizeStaffEmail, staffEmailHash } from "@/lib/auth/staff-email";
import { generateTemporaryPassword } from "@/lib/auth/temporary-password";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { pingIndexNow } from "@/lib/seo/indexnow";
import { pingAgencyPageById } from "@/lib/seo/indexnow-pages";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  agencyIdSchema,
  agencyTaglineSchema,
  createAgencySchema,
  createStaffSchema,
  disabledFlagSchema,
  setDisabledSchema,
  updateAgencySchema,
  userIdSchema,
} from "./schemas";

// Admin actions (spec 0002 API surface). Each runs requireAdmin first (AC-18), writes with the
// admin's own session so audit entries name the real actor, and uses the secret key only where
// Supabase requires it: creating and deleting auth users, setting passwords, and bans.

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function revalidateAdmin() {
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
}

type LoginRef = { user_id: string } | { user_id: string }[] | null;
function loginIds(login: LoginRef): string[] {
  if (!login) return [];
  return (Array.isArray(login) ? login : [login]).map((l) => l.user_id);
}

/**
 * The update for a disable or enable that actually changes state. A disable needs a reason and an
 * explicit confirmation; a retry of a state that already holds never gets here, so it needs neither.
 */
function stateChange(
  disabled: boolean,
  formData: FormData,
):
  | { ok: true; data: { disabled_at: string | null; disabled_reason: string | null } }
  | { ok: false; code: string } {
  if (!disabled) return ok({ disabled_at: null, disabled_reason: null });
  const parsed = setDisabledSchema.safeParse({
    disabled: "true",
    reason: field(formData, "reason"),
    confirm: field(formData, "confirm") || undefined,
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  return ok({ disabled_at: new Date().toISOString(), disabled_reason: parsed.data.reason });
}

// ------------------------------------------------------------------------------- agencies

export async function createAgency(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = createAgencySchema.safeParse({
    slug: field(formData, "slug"),
    name: field(formData, "name"),
    nameAr: field(formData, "nameAr"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("agencies")
    .insert({ slug: parsed.data.slug, name: parsed.data.name, name_ar: parsed.data.nameAr })
    .select("id")
    .single();
  if (error) return refusal(error, "createAgency");

  revalidateAdmin();
  return ok({ id: data.id });
}

/** The agency's names; owner 2026-12-11: an agency login renames its own agency (audited). */
export async function updateAgency(_previous: unknown, formData: FormData): Promise<ActionResult> {
  const guard = await requireListingEditor(field(formData, "id"));
  if (!guard.ok) return guard;

  const parsed = updateAgencySchema.safeParse({
    id: field(formData, "id"),
    name: field(formData, "name"),
    nameAr: field(formData, "nameAr"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("agencies")
    .update({ name: parsed.data.name, name_ar: parsed.data.nameAr })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return refusal(error, "updateAgency");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  // SEO and GEO plan §10: the agency's names and title show on its public page.
  await pingAgencyPageById(guard.supabase, parsed.data.id);
  return ok(undefined);
}

/**
 * Spec 0005 AC-13: the public title shown under the agency name (blank clears it; audited). Owner
 * 2026-12-11: also an agency login, for its own agency.
 */
export async function setAgencyTagline(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireListingEditor(field(formData, "id"));
  if (!guard.ok) return guard;

  const parsed = agencyTaglineSchema.safeParse({
    id: field(formData, "id"),
    tagline: field(formData, "tagline"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("agencies")
    .update({ tagline: parsed.data.tagline })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return refusal(error, "setAgencyTagline");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  await pingAgencyPageById(guard.supabase, parsed.data.id);
  return ok(undefined);
}

/**
 * AC-9: disable (reason + confirmation) or enable, then re sync the auth ban of the agency's login.
 * Asking for the state that already holds writes nothing and only re syncs, so a run after
 * `ban_sync_failed` finishes the job without a second audit entry.
 */
export async function setAgencyDisabled(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ disabled: boolean }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const id = agencyIdSchema.safeParse(field(formData, "id"));
  if (!id.success) return fail("not_found");
  const requested = disabledFlagSchema.safeParse(field(formData, "disabled"));
  if (!requested.success) return fail("invalid_input");
  const disabled = requested.data;

  const { data: agency, error: readError } = await guard.supabase
    .from("agencies")
    .select("id, disabled_at, login:staff_members(user_id)")
    .eq("id", id.data)
    .maybeSingle();
  if (readError) return refusal(readError, "setAgencyDisabled read");
  if (!agency) return fail("not_found");

  const alreadyInState = (agency.disabled_at !== null) === disabled;
  if (!alreadyInState) {
    const change = stateChange(disabled, formData);
    if (!change.ok) return change;
    const { data: changed, error } = await guard.supabase
      .from("agencies")
      .update(change.data)
      .eq("id", agency.id)
      .select("slug, trips(slug, status)");
    if (error) return refusal(error, "setAgencyDisabled");
    // Spec 0018 AC-15: the agency page and its published trips appear or disappear together.
    const pages = changed[0];
    if (pages) {
      pingIndexNow([
        `/agencies/${pages.slug}`,
        ...pages.trips
          .filter((trip) => trip.status === "published")
          .map((trip) => `/trips/${trip.slug}`),
      ]);
    }
  }

  const synced = await syncAccessBans(loginIds(agency.login));
  revalidateAdmin();
  if (!synced) return fail("ban_sync_failed");
  if (alreadyInState && disabled) return fail("already_disabled");
  return ok({ disabled });
}

// ------------------------------------------------------------------------------- staff

/**
 * AC-6, AC-7: preconditions are checked with the admin's session before any auth user exists; the
 * auth user is created with the secret key; the staff row is inserted with the admin's session (so
 * the audit names the admin); if that insert fails, the auth user is deleted again.
 */
export async function createStaffUser(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ userId: string; email: string; temporaryPassword: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = createStaffSchema.safeParse({
    role: field(formData, "role"),
    email: field(formData, "email"),
    displayName: field(formData, "displayName"),
    phone: field(formData, "phone"),
    agencyId: field(formData, "agencyId"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const input = parsed.data;

  if (input.agencyId) {
    const { data: agency, error } = await guard.supabase
      .from("agencies")
      .select("id, disabled_at, login:staff_members(user_id)")
      .eq("id", input.agencyId)
      .maybeSingle();
    if (error) return refusal(error, "createStaffUser agency check");
    if (!agency) return fail("not_found");
    if (agency.disabled_at) return fail("agency_disabled");
    if (loginIds(agency.login).length > 0) return fail("agency_has_login");
  }

  const { data: existing, error: emailError } = await guard.supabase
    .from("staff_members")
    .select("user_id")
    .eq("email", input.email)
    .maybeSingle();
  if (emailError) return refusal(emailError, "createStaffUser email check");
  if (existing) return fail("email_in_use");

  const temporaryPassword = generateTemporaryPassword();
  const admin = createAdminClient();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: input.email,
    password: temporaryPassword,
    email_confirm: true,
  });
  if (createError) {
    if (createError.code === "email_exists") {
      // Spec 0012 AC-11: a tourist's email can never become a staff login.
      const { data: tourist, error: touristError } = await admin
        .schema("api")
        .rpc("is_tourist_email", { p_email: input.email });
      if (touristError) return refusal(touristError, "createStaffUser tourist check");
      return fail(tourist ? "tourist_account" : "email_in_use");
    }
    throw new Error(`Creating the auth user failed (${createError.code ?? "unknown"}).`);
  }
  const userId = created.user.id;

  const { error: insertError } = await guard.supabase.from("staff_members").insert({
    user_id: userId,
    role: input.role,
    agency_id: input.agencyId,
    email: input.email,
    display_name: input.displayName,
    phone: input.phone,
    must_change_password: true,
    password_issued_at: new Date().toISOString(),
  });
  if (insertError) {
    const { error: cleanupError } = await admin.auth.admin.deleteUser(userId);
    if (cleanupError) {
      logger.error("createStaffUser: deleting the orphaned auth user failed", {
        userId,
        code: cleanupError.code ?? "unknown",
      });
    }
    return refusal(insertError, "createStaffUser insert");
  }

  revalidateAdmin();
  return ok({ userId, email: input.email, temporaryPassword });
}

/**
 * AC-7: a new temporary password, shown once. The "must change password" mark is set first (with the
 * admin's session, audited as staff.password_issued), so a failure afterwards can never leave a
 * temporary password without the forced change. It also clears the email's sign in lock (spec 0023,
 * security review 2026-12-13), so a login strangers keep locked can sign in with it on any browser.
 */
export async function issueTemporaryPassword(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ email: string; temporaryPassword: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const userId = userIdSchema.safeParse(field(formData, "userId"));
  if (!userId.success) return fail("not_found");

  const { data: marked, error: markError } = await guard.supabase
    .from("staff_members")
    .update({ must_change_password: true, password_issued_at: new Date().toISOString() })
    .eq("user_id", userId.data)
    .select("email");
  if (markError) return refusal(markError, "issueTemporaryPassword mark");
  const target = marked[0];
  if (!target) return fail("not_found");

  const temporaryPassword = generateTemporaryPassword();
  const { error } = await createAdminClient().auth.admin.updateUserById(userId.data, {
    password: temporaryPassword,
  });
  if (error) throw new Error(`Setting the temporary password failed (${error.code ?? "unknown"}).`);

  // The password is set: a failed unlock is logged, never thrown, so the admin still sees it once.
  const email = normalizeStaffEmail(target.email);
  if (email) {
    const { error: clearError } = await createAdminClient()
      .schema("api")
      .rpc("clear_staff_sign_in_lock", { p_email_hash: staffEmailHash(email) });
    if (clearError) {
      logger.error("issueTemporaryPassword: clearing the sign in lock failed", {
        code: clearError.code,
      });
    }
  }

  revalidateAdmin();
  return ok({ email: target.email, temporaryPassword });
}

/** AC-10: disable (reason + confirmation) or enable a staff user, then re sync their auth ban. */
export async function setStaffDisabled(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ disabled: boolean }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const userId = userIdSchema.safeParse(field(formData, "userId"));
  if (!userId.success) return fail("not_found");
  const requested = disabledFlagSchema.safeParse(field(formData, "disabled"));
  if (!requested.success) return fail("invalid_input");
  const disabled = requested.data;
  if (disabled && userId.data === guard.staff.userId) return fail("cannot_disable_self");

  const { data: target, error: readError } = await guard.supabase
    .from("staff_members")
    .select("user_id, disabled_at, agency:agencies(disabled_at)")
    .eq("user_id", userId.data)
    .maybeSingle();
  if (readError) return refusal(readError, "setStaffDisabled read");
  if (!target) return fail("not_found");

  const alreadyInState = (target.disabled_at !== null) === disabled;
  if (!alreadyInState) {
    const change = stateChange(disabled, formData);
    if (!change.ok) return change;
    const { error } = await guard.supabase
      .from("staff_members")
      .update(change.data)
      .eq("user_id", target.user_id);
    if (error) return refusal(error, "setStaffDisabled");
  }

  const synced = await syncAccessBans([target.user_id]);
  revalidateAdmin();
  if (!synced) return fail("ban_sync_failed");
  if (alreadyInState && disabled) return fail("already_disabled");
  // Enabled, but still blocked by a disabled agency: say so instead of reporting success.
  if (!disabled && target.agency?.disabled_at) return fail("agency_disabled");
  return ok({ disabled });
}
