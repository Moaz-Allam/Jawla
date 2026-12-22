"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireStaff } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import {
  confirmUploads,
  removeMediaFiles,
  removeStaleUploads,
  reserveUploads,
} from "@/lib/media/server";
import { pingAgencyPageById } from "@/lib/seo/indexnow-pages";
import type { PreparedUpload, UploadTicket } from "@/lib/media/types";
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
// returns expected refusals as codes. Files upload straight from the browser to Cloudflare R2 with an
// upload signed here for a path reserved in the caller's session (spec 0027); the file is confirmed in
// storage before the path is saved, and the guard checks the confirmed file. The service role is used
// only to record what storage holds (confirmUploads).
// Spec 0014: the logo and media actions also serve an agency login, for its own agency only (checked
// here, and again by row level security, the reservation, and the guards). Owner 2026-12-11: the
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

/** Removes the given files unless something still uses them (the database decides). */
async function removeUnused(
  supabase: Parameters<typeof removeMediaFiles>[0],
  files: string[],
  agencyId: string,
): Promise<void> {
  await removeMediaFiles(supabase, files, { agencyId });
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
  // SEO and GEO plan §10: profile, logo, and media edits change the public agency page.
  await pingAgencyPageById(guard.supabase, parsed.data.id);
  return ok(undefined);
}

// ------------------------------------------------------------------------------- logo (AC-7)

/** A fresh, never reused logo path in the agency's folder, named after the encoded type, signed. */
export async function prepareAgencyLogoUpload(input: unknown): Promise<ActionResult<UploadTicket>> {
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
  // Every editor sweeps first (an admin every folder): rows held back 30 minutes go here.
  await removeStaleUploads(guard.supabase);
  const extension = LOGO_EXTENSIONS[parsed.data.contentType];
  const reserved = await reserveUploads(
    guard.supabase,
    [
      {
        path: `agencies/${data.id}/logo-${crypto.randomUUID()}.${extension}`,
        contentType: parsed.data.contentType,
        byteSize: parsed.data.byteSize,
      },
    ],
    { agencyId: data.id },
  );
  if (!reserved.ok) return reserved;
  const [ticket] = reserved.data;
  if (!ticket) throw new Error("prepareAgencyLogoUpload reserved no file.");
  return ok(ticket);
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
  if (path && path !== current.logo_path) await confirmUploads([path], { agencyId });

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
  await pingAgencyPageById(guard.supabase, agencyId);
  return ok(undefined);
}

// ------------------------------------------------------------------------------- media (AC-8)

/** A fresh, signed upload (plus one for a video's poster), after the limit check. */
export async function prepareAgencyMediaUpload(
  input: unknown,
): Promise<ActionResult<PreparedUpload>> {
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
  // Every editor sweeps first (an admin every folder): rows held back 30 minutes go here.
  await removeStaleUploads(guard.supabase);

  const name = crypto.randomUUID();
  const rule = MEDIA_RULES[kind];
  // The database row id, never the caller spelling (an uppercase uuid would fail the folder rules).
  const files = [
    {
      path: `agencies/${agency.id}/${name}.${rule.extension}`,
      contentType: rule.contentType,
      byteSize: parsed.data.byteSize,
    },
  ];
  if (kind === "video" && parsed.data.posterBytes) {
    files.push({
      path: `agencies/${agency.id}/${name}-poster.jpg`,
      contentType: MEDIA_RULES.poster.contentType,
      byteSize: parsed.data.posterBytes,
    });
  }
  const reserved = await reserveUploads(guard.supabase, files, { agencyId: agency.id });
  if (!reserved.ok) return reserved;
  const [file, poster] = reserved.data;
  if (!file) throw new Error("prepareAgencyMediaUpload reserved no file.");
  return ok({ file, poster: poster ?? null });
}

/**
 * Records an uploaded file once storage confirms it. On a refusal the uploaded files are removed
 * unless something uses them.
 */
export async function addAgencyMedia(input: unknown): Promise<ActionResult<{ id: string }>> {
  const guard = await requireMediaEditor(inputAgencyId(input));
  if (!guard.ok) return guard;

  const parsed = addAgencyMediaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const media = parsed.data;
  const files = [media.path, ...(media.posterPath ? [media.posterPath] : [])];
  await confirmUploads(files, { agencyId: media.agencyId });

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
    await removeUnused(guard.supabase, files, media.agencyId);
    return refusal(error, "addAgencyMedia");
  }

  revalidateAdmin();
  await pingAgencyPageById(guard.supabase, media.agencyId);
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
    .select("id, agency_id");
  if (error) return refusal(error, "updateAgencyMediaCaption");
  const changed = data[0];
  if (!changed) return fail("not_found");

  revalidateAdmin();
  await pingAgencyPageById(guard.supabase, changed.agency_id);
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
  await pingAgencyPageById(guard.supabase, item.agency_id);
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
  await pingAgencyPageById(guard.supabase, removed.agency_id);
  return ok(undefined);
}
