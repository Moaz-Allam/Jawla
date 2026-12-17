"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireStaff } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { removeMediaFiles, removeStaleAgencyUploads, unreferencedFiles } from "@/lib/media/server";
import { moveInOrder } from "@/lib/trips/content";
import { MEDIA_RULES } from "@/lib/trips/schemas";
import {
  addAgencyMediaSchema,
  AGENCY_MEDIA_LIMITS,
  agencyMediaCaptionSchema,
  agencyMediaIdSchema,
  agencyProfileSchema,
  LOGO_EXTENSIONS,
  moveAgencyMediaSchema,
  prepareAgencyMediaSchema,
  prepareLogoUploadSchema,
  setLogoSchema,
} from "./schemas";

// Agency profile, logo, and media actions (spec 0006 API surface, AC-7, AC-8). Each checks the
// caller first, writes with the caller's own session (RLS, the guards, and the audit log apply), and
// returns expected refusals as codes. Files upload straight from the browser to a path prepared here;
// the guard checks the stored file when the path is saved. No secret key is used.
// Spec 0014: the logo and media actions also serve an agency login, for its own agency only (checked
// here, and again by row level security, the storage policies, and the guards). Owner 2026-12-11: the
// profile text too.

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

/**
 * Spec 0014: an admin (any agency) or an agency login (its own agency only). With `agencyId` null
 * (an action addressed by media id) any agency login passes here; row level security then limits it
 * to its own rows.
 */
async function requireMediaEditor(agencyId: string | null) {
  const guard = await requireStaff();
  if (!guard.ok) return guard;
  if (guard.staff.role === "admin") return guard;
  const own = guard.staff.agency?.id ?? null;
  if (guard.staff.role === "agency" && own !== null && (agencyId === null || agencyId === own)) {
    return guard;
  }
  return fail("forbidden");
}

/** The agency id an input names, before validation (the schemas check it properly). */
function inputAgencyId(input: unknown): string {
  const value =
    typeof input === "object" && input !== null ? (input as { agencyId?: unknown }).agencyId : null;
  return typeof value === "string" ? value : "";
}

/** Removes the given files unless an agency media row or a logo still uses them. */
async function removeUnused(
  supabase: Parameters<typeof unreferencedFiles>[0],
  files: string[],
  agencyId: string,
): Promise<void> {
  await removeMediaFiles(supabase, await unreferencedFiles(supabase, files, "agency"), {
    agencyId,
  });
}

// ------------------------------------------------------------------------------- profile (AC-7)

/**
 * About, office area, and founding year; one `agency.updated` audit entry per change. Owner
 * 2026-12-11: also an agency login, for its own agency.
 */
export async function updateAgencyProfile(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireMediaEditor(field(formData, "id"));
  if (!guard.ok) return guard;

  const parsed = agencyProfileSchema().safeParse({
    id: field(formData, "id"),
    about: field(formData, "about"),
    officeArea: field(formData, "officeArea"),
    foundedYear: field(formData, "foundedYear"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("agencies")
    .update({
      about: parsed.data.about,
      office_area: parsed.data.officeArea,
      founded_year: parsed.data.foundedYear,
    })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return refusal(error, "updateAgencyProfile");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  return ok(undefined);
}

// ------------------------------------------------------------------------------- logo (AC-7)

/** A fresh, never reused logo path in the agency's folder, named after the encoded type. */
export async function prepareAgencyLogoUpload(
  input: unknown,
): Promise<ActionResult<{ path: string }>> {
  const guard = await requireMediaEditor(inputAgencyId(input));
  if (!guard.ok) return guard;

  const parsed = prepareLogoUploadSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("agencies")
    .select("id")
    .eq("id", parsed.data.agencyId)
    .maybeSingle();
  if (error) return refusal(error, "prepareAgencyLogoUpload");
  if (!data) return fail("not_found");
  await removeStaleAgencyUploads(guard.supabase, data.id);
  const extension = LOGO_EXTENSIONS[parsed.data.contentType];
  return ok({ path: `agencies/${data.id}/logo-${crypto.randomUUID()}.${extension}` });
}

/**
 * Sets, replaces, or removes the logo. The old file is deleted after the new path is saved; when the
 * guard refuses, the new upload is removed unless something already uses it.
 */
export async function setAgencyLogo(input: unknown): Promise<ActionResult> {
  const guard = await requireMediaEditor(inputAgencyId(input));
  if (!guard.ok) return guard;

  const parsed = setLogoSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { agencyId, path } = parsed.data;

  const { data: current, error: readError } = await guard.supabase
    .from("agencies")
    .select("logo_path")
    .eq("id", agencyId)
    .maybeSingle();
  if (readError) return refusal(readError, "setAgencyLogo read");
  if (!current) {
    if (path) await removeUnused(guard.supabase, [path], agencyId);
    return fail("not_found");
  }

  const { data, error } = await guard.supabase
    .from("agencies")
    .update({ logo_path: path })
    .eq("id", agencyId)
    .select("id");
  if (error || data.length === 0) {
    if (path && path !== current.logo_path) await removeUnused(guard.supabase, [path], agencyId);
    return error ? refusal(error, "setAgencyLogo") : fail("not_found");
  }

  if (current.logo_path && current.logo_path !== path) {
    await removeUnused(guard.supabase, [current.logo_path], agencyId);
  }
  revalidateAdmin();
  return ok(undefined);
}

// ------------------------------------------------------------------------------- media (AC-8)

export type PreparedAgencyUpload = { path: string; posterPath: string | null };

/** A fresh path for one upload (plus one for a video's poster), after the limit check. */
export async function prepareAgencyMediaUpload(
  input: unknown,
): Promise<ActionResult<PreparedAgencyUpload>> {
  const guard = await requireMediaEditor(inputAgencyId(input));
  if (!guard.ok) return guard;

  const parsed = prepareAgencyMediaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { agencyId, kind } = parsed.data;

  const { data: agency, error: agencyError } = await guard.supabase
    .from("agencies")
    .select("id")
    .eq("id", agencyId)
    .maybeSingle();
  if (agencyError) return refusal(agencyError, "prepareAgencyMediaUpload agency");
  if (!agency) return fail("not_found");

  const { count, error } = await guard.supabase
    .from("agency_media")
    .select("id", { count: "exact", head: true })
    .eq("agency_id", agencyId)
    .eq("kind", kind);
  if (error) return refusal(error, "prepareAgencyMediaUpload count");
  if ((count ?? 0) >= AGENCY_MEDIA_LIMITS[kind]) return fail("media_limit");
  await removeStaleAgencyUploads(guard.supabase, agency.id);

  const name = crypto.randomUUID();
  return ok({
    // The database row id, never the caller spelling (an uppercase uuid would fail the folder rules).
    path: `agencies/${agency.id}/${name}.${MEDIA_RULES[kind].extension}`,
    posterPath: kind === "video" ? `agencies/${agency.id}/${name}-poster.jpg` : null,
  });
}

/** Records an uploaded file. On a refusal the uploaded files are removed unless something uses them. */
export async function addAgencyMedia(input: unknown): Promise<ActionResult<{ id: string }>> {
  const guard = await requireMediaEditor(inputAgencyId(input));
  if (!guard.ok) return guard;

  const parsed = addAgencyMediaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const media = parsed.data;

  const { data, error } = await guard.supabase
    .from("agency_media")
    .insert({
      agency_id: media.agencyId,
      kind: media.kind,
      storage_path: media.path,
      poster_path: media.posterPath,
      width: media.width,
      height: media.height,
    })
    .select("id")
    .single();
  if (error) {
    const files = [media.path, ...(media.posterPath ? [media.posterPath] : [])];
    await removeUnused(guard.supabase, files, media.agencyId);
    return refusal(error, "addAgencyMedia");
  }

  revalidateAdmin();
  return ok({ id: data.id });
}

/** Photos only; the caption is the photo's alt text on the agency page. */
export async function updateAgencyMediaCaption(input: unknown): Promise<ActionResult> {
  const guard = await requireMediaEditor(null);
  if (!guard.ok) return guard;

  const parsed = agencyMediaCaptionSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("agency_media")
    .update({ caption: parsed.data.caption })
    .eq("id", parsed.data.mediaId)
    .eq("kind", "photo")
    .select("id");
  if (error) return refusal(error, "updateAgencyMediaCaption");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  return ok(undefined);
}

/**
 * Moves one item up or down, as moveTripMedia: renumbers the agency's media 0 to n minus 1 in the
 * current order, then swaps the two neighbours. Only positions change, which writes no audit entry.
 */
export async function moveAgencyMedia(input: unknown): Promise<ActionResult<{ order: string[] }>> {
  const guard = await requireMediaEditor(null);
  if (!guard.ok) return guard;

  const parsed = moveAgencyMediaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data: item, error: itemError } = await guard.supabase
    .from("agency_media")
    .select("agency_id")
    .eq("id", parsed.data.mediaId)
    .maybeSingle();
  if (itemError) return refusal(itemError, "moveAgencyMedia item");
  if (!item) return fail("not_found");

  const { data: rows, error: listError } = await guard.supabase
    .from("agency_media")
    .select("id, position")
    .eq("agency_id", item.agency_id)
    .order("position")
    .order("created_at");
  if (listError) return refusal(listError, "moveAgencyMedia list");

  const order = moveInOrder(
    rows.map((row) => row.id),
    parsed.data.mediaId,
    parsed.data.direction,
  );

  const current = new Map(rows.map((row) => [row.id, row.position]));
  for (const [position, id] of order.entries()) {
    if (current.get(id) === position) continue;
    const { error } = await guard.supabase.from("agency_media").update({ position }).eq("id", id);
    if (error) return refusal(error, "moveAgencyMedia update");
  }

  revalidateAdmin();
  return ok({ order });
}

/** Deletes the row (audited), then its files. */
export async function deleteAgencyMedia(input: unknown): Promise<ActionResult> {
  const guard = await requireMediaEditor(null);
  if (!guard.ok) return guard;

  const mediaId = agencyMediaIdSchema.safeParse(
    typeof input === "object" && input !== null ? (input as { mediaId?: unknown }).mediaId : null,
  );
  if (!mediaId.success) return fail("not_found");

  const { data, error } = await guard.supabase
    .from("agency_media")
    .delete()
    .eq("id", mediaId.data)
    .select("agency_id, storage_path, poster_path");
  if (error) return refusal(error, "deleteAgencyMedia");
  const removed = data[0];
  if (!removed) return fail("not_found");

  await removeMediaFiles(
    guard.supabase,
    [removed.storage_path, ...(removed.poster_path ? [removed.poster_path] : [])],
    { agencyId: removed.agency_id, mediaId: mediaId.data },
  );
  revalidateAdmin();
  return ok(undefined);
}
