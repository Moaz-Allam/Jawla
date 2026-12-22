"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { platform } from "@/config/platform";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { syncAccessBans } from "@/lib/auth/access-sync";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { approvalBlocked, checkedCount, matchesDocumentType } from "./logic";
import {
  approveWithoutChecksSchema,
  DOCUMENT_EXTENSIONS,
  documentRefSchema,
  prepareDocumentSchema,
  saveItemSchema,
  saveVerificationSchema,
  setDocumentSchema,
  type VerificationStatus,
} from "./schemas";

// Agency verification actions (spec 0006 slice 08b API surface, AC-15 to AC-19). Each runs
// requireAdmin first and writes with the admin's own session, so row level security, the guards, and
// the audit triggers apply; the secret key is used only by the ban sync, as "Disable access" does.
// Notes, values, and document paths are never logged (AC-16).

type Supabase = Extract<Awaited<ReturnType<typeof requireAdmin>>, { ok: true }>["supabase"];

const BUCKET = "verification";

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  if (error.code === "23503") return fail("not_found");
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function revalidateAdmin() {
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
}

type LoginRef = { user_id: string } | { user_id: string }[] | null;
function loginIds(login: LoginRef): string[] {
  if (!login) return [];
  return (Array.isArray(login) ? login : [login]).map((l) => l.user_id);
}

/** Removes files from the private bucket; a failure is logged (never the paths) and leaves an orphan. */
async function removeDocuments(supabase: Supabase, paths: string[], agencyId: string) {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) {
    logger.error("verification: removing documents failed", {
      agencyId,
      files: paths.length,
      code: error.name,
    });
  }
}

/** A refused save removes the new upload only when no item uses it (a replayed call never deletes a live file). */
async function removeIfUnused(supabase: Supabase, path: string, agencyId: string) {
  const { data, error } = await supabase
    .from("agency_verification_items")
    .select("document_path")
    .in("document_path", [path]);
  if (error) throw new Error(`Checking document references failed (${error.code ?? "unknown"}).`);
  if (data.length === 0) await removeDocuments(supabase, [path], agencyId);
}

/** The upload's first bytes against its extension: "ok", or the refusal code. */
async function checkStoredType(
  supabase: Supabase,
  path: string,
): Promise<"ok" | "upload_missing" | "invalid_type"> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) return "upload_missing";
  const head = new Uint8Array(await data.slice(0, 16).arrayBuffer());
  return matchesDocumentType(head, path.slice(path.lastIndexOf(".") + 1)) ? "ok" : "invalid_type";
}

async function readItem(supabase: Supabase, agencyId: string, requirement: string) {
  const { data, error } = await supabase
    .from("agency_verification_items")
    .select("id, value, checked_at, document_path")
    .eq("agency_id", agencyId)
    .eq("requirement", requirement)
    .maybeSingle();
  if (error) throw new Error(`Reading a verification item failed (${error.code ?? "unknown"}).`);
  return data;
}

// ------------------------------------------------------------------------------- record

/**
 * AC-15, AC-16, AC-19: status and notes. Moving into Approved needs every requirement checked
 * (amended 2026-11-20). Every save with status Suspended re syncs the agency login's ban (the trigger
 * disabled the agency in the same transaction), so a retry after `ban_sync_failed` converges.
 */
export async function saveAgencyVerification(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ status: VerificationStatus }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = saveVerificationSchema.safeParse({
    agencyId: field(formData, "agencyId"),
    status: field(formData, "status"),
    notes: field(formData, "notes"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { agencyId, status, notes } = parsed.data;

  const { data: record, error: recordError } = await guard.supabase
    .from("agency_verifications")
    .select("status")
    .eq("agency_id", agencyId)
    .maybeSingle();
  if (recordError) return refusal(recordError, "saveAgencyVerification read");
  if (!record) return fail("not_found");

  // The database refuses it too (`unchecked_items`); asking first skips a doomed write.
  if (status === "approved" && record.status !== "approved") {
    const { data: items, error: itemsError } = await guard.supabase
      .from("agency_verification_items")
      .select("requirement, checked_at")
      .eq("agency_id", agencyId);
    if (itemsError) return refusal(itemsError, "saveAgencyVerification items");
    const checked = checkedCount(
      items.map((item) => ({
        id: "",
        requirement: item.requirement,
        value: null,
        documentPath: null,
        checkedAt: item.checked_at,
      })),
    );
    if (approvalBlocked({ from: record.status as VerificationStatus, to: status, checked })) {
      return fail("unchecked_items");
    }
  }

  const { data, error } = await guard.supabase
    .from("agency_verifications")
    .update({ status, notes })
    .eq("agency_id", agencyId)
    .select("agency_id");
  if (error) return refusal(error, "saveAgencyVerification");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  if (status === "suspended") {
    const { data: agency, error: agencyError } = await guard.supabase
      .from("agencies")
      .select("id, login:staff_members(user_id)")
      .eq("id", agencyId)
      .maybeSingle();
    if (agencyError || !agency) return fail("ban_sync_failed");
    const synced = await syncAccessBans(loginIds(agency.login));
    if (!synced) return fail("ban_sync_failed");
  }
  return ok({ status });
}

/**
 * Owner 2026-12-22: approves an agency without its five requirement checks
 * (`api.admin_approve_agency_without_checks`). The record says so, no item is marked checked, and
 * the audit action is `agency_verification.approved_without_checks`.
 */
export async function approveAgencyWithoutChecks(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ approved: true }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = approveWithoutChecksSchema.safeParse({ agencyId: field(formData, "agencyId") });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  if (field(formData, "confirm") !== "yes") return fail("confirm_required");

  const { error } = await guard.supabase
    .schema("api")
    .rpc("admin_approve_agency_without_checks", { p_agency_id: parsed.data.agencyId });
  if (error) return refusal(error, "approveAgencyWithoutChecks");

  revalidateAdmin();
  return ok({ approved: true });
}

// ------------------------------------------------------------------------------- items

/**
 * AC-15: one requirement's value and mark. The guard keeps a kept mark's original time and clears
 * the mark when the value changes, so `cleared` tells the admin to check the new value again.
 */
export async function saveVerificationItem(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ checked: boolean; cleared: boolean }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = saveItemSchema.safeParse({
    agencyId: field(formData, "agencyId"),
    requirement: field(formData, "requirement"),
    value: field(formData, "value"),
    checked: field(formData, "checked") || undefined,
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { agencyId, requirement, value, checked } = parsed.data;
  const mark = checked ? new Date().toISOString() : null;

  const existing = await readItem(guard.supabase, agencyId, requirement);
  let checkedAt: string | null;
  if (!existing) {
    const { data, error } = await guard.supabase
      .from("agency_verification_items")
      .insert({ agency_id: agencyId, requirement, value, checked_at: mark })
      .select("id, checked_at")
      .single();
    if (error) return refusal(error, "saveVerificationItem insert");
    checkedAt = data.checked_at;
  } else {
    const { data, error } = await guard.supabase
      .from("agency_verification_items")
      .update({ value, checked_at: mark })
      .eq("id", existing.id)
      .select("id, checked_at");
    if (error) return refusal(error, "saveVerificationItem");
    if (data.length === 0) return fail("not_found");
    checkedAt = data[0]!.checked_at;
  }

  revalidateAdmin();
  return ok({ checked: checkedAt !== null, cleared: checked && checkedAt === null });
}

// ------------------------------------------------------------------------------- documents (AC-17)

/** A fresh, never reused path in the agency's folder of the private bucket, named after the type. */
export async function prepareVerificationDocument(
  input: unknown,
): Promise<ActionResult<{ path: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = prepareDocumentSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("agencies")
    .select("id")
    .eq("id", parsed.data.agencyId)
    .maybeSingle();
  if (error) return refusal(error, "prepareVerificationDocument");
  if (!data) return fail("not_found");
  const extension = DOCUMENT_EXTENSIONS[parsed.data.contentType];
  // The database row id, never the caller spelling (an uppercase uuid would fail the folder rules).
  return ok({ path: `${data.id}/${crypto.randomUUID()}.${extension}` });
}

/**
 * Saves an uploaded document on its item (creating the item when needed). The guard checks the
 * stored file and clears the item's mark; the replaced file is deleted after the save. A refused
 * save removes the new upload unless an item already uses it.
 */
export async function setVerificationDocument(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = setDocumentSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { agencyId, requirement, path } = parsed.data;

  const existing = await readItem(guard.supabase, agencyId, requirement);
  if (existing?.document_path === path) return ok(undefined);

  // The stored bytes must match the extension (Storage keeps the declared type only).
  const content = await checkStoredType(guard.supabase, path);
  if (content !== "ok") {
    await removeIfUnused(guard.supabase, path, agencyId);
    return fail(content);
  }

  let refused: { ok: false; code: string } | null = null;
  if (existing) {
    // Only over the path that was read: a parallel replace makes this change nothing, and the
    // other save's file is never orphaned or deleted by this one.
    const update = guard.supabase
      .from("agency_verification_items")
      .update({ document_path: path })
      .eq("id", existing.id);
    const { data, error } = await (
      existing.document_path === null
        ? update.is("document_path", null)
        : update.eq("document_path", existing.document_path)
    ).select("id");
    if (error) refused = refusal(error, "setVerificationDocument");
    else if (data.length === 0) refused = fail("item_changed");
  } else {
    const { error } = await guard.supabase
      .from("agency_verification_items")
      .insert({ agency_id: agencyId, requirement, document_path: path })
      .select("id")
      .single();
    if (error) refused = refusal(error, "setVerificationDocument");
  }
  if (refused) {
    await removeIfUnused(guard.supabase, path, agencyId);
    return refused;
  }

  if (existing?.document_path && existing.document_path !== path) {
    await removeDocuments(guard.supabase, [existing.document_path], agencyId);
  }
  revalidateAdmin();
  return ok(undefined);
}

/** Removes an item's document: the path first (which clears the mark), then the file. */
export async function removeVerificationDocument(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = documentRefSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { agencyId, requirement } = parsed.data;

  const existing = await readItem(guard.supabase, agencyId, requirement);
  if (!existing?.document_path) return ok(undefined);
  const { data, error } = await guard.supabase
    .from("agency_verification_items")
    .update({ document_path: null })
    .eq("id", existing.id)
    .select("id");
  if (error) return refusal(error, "removeVerificationDocument");
  if (data.length === 0) return fail("not_found");

  await removeDocuments(guard.supabase, [existing.document_path], agencyId);
  revalidateAdmin();
  return ok(undefined);
}

/**
 * A signed link to the document, valid for `platform.verificationSignedUrlSeconds`, made with the
 * admin's own session (the bucket's select policy is admins only). The page opens it in this tab.
 */
export async function openVerificationDocument(
  input: unknown,
): Promise<ActionResult<{ url: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = documentRefSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { agencyId, requirement } = parsed.data;

  const existing = await readItem(guard.supabase, agencyId, requirement);
  if (!existing?.document_path) return fail("not_found");
  const { data, error } = await guard.supabase.storage
    .from(BUCKET)
    .createSignedUrl(existing.document_path, platform.verificationSignedUrlSeconds);
  if (error || !data) {
    logger.error("verification: signing a document link failed", {
      agencyId,
      code: error?.name ?? "unknown",
    });
    return fail("not_found");
  }
  return ok({ url: data.signedUrl });
}
