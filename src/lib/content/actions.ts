"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import type { Database } from "@/lib/supabase/database.types";
import {
  createDestinationSchema,
  prepareContentImageSchema,
  renameDestinationSchema,
  setDestinationImageCreditSchema,
  setDestinationImageSchema,
  setHeroImageSchema,
} from "./schemas";

// Admin content actions (spec 0005 API surface, AC-13): destinations (add, rename, image) and the
// home hero image. Each runs requireAdmin first, writes with the admin's own session (RLS, guards,
// and the audit log apply), and returns expected refusals as codes. Images upload straight from the
// browser to the path prepared here; the guard checks the file when the path is saved.

type Client = SupabaseClient<Database>;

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
}

/** Removes files from the bucket; a failure is logged and leaves a harmless orphan. */
async function removeFiles(supabase: Client, paths: string[], operation: string): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from("media").remove(paths);
  if (error)
    logger.warn(`${operation}: file removal failed`, {
      paths: paths.join(","),
      error: error.message,
    });
}

// ------------------------------------------------------------------------------- uploads

export type PreparedContentUpload = { path: string };

/** A fresh, never reused path for a destination image or the hero image (JPEG only). */
export async function prepareContentImageUpload(
  input: unknown,
): Promise<ActionResult<PreparedContentUpload>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = prepareContentImageSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const name = crypto.randomUUID();
  if (parsed.data.target === "hero") return ok({ path: `site/hero-${name}.jpg` });

  const { data, error } = await guard.supabase
    .from("destinations")
    .select("id")
    .eq("id", parsed.data.id ?? "")
    .maybeSingle();
  if (error) return refusal(error, "prepareContentImageUpload");
  if (!data) return fail("not_found");
  return ok({ path: `destinations/${data.id}/${name}.jpg` });
}

// ------------------------------------------------------------------------------- destinations

/** Adds a destination (spec 0003 AC-1 rules: slug fixed after creation, name unique ignoring case). */
export async function createDestination(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = createDestinationSchema.safeParse({
    name: field(formData, "name"),
    nameAr: field(formData, "nameAr"),
    slug: field(formData, "slug"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("destinations")
    .insert({ name: parsed.data.name, name_ar: parsed.data.nameAr, slug: parsed.data.slug })
    .select("id")
    .single();
  if (error) return refusal(error, "createDestination");

  revalidateAdmin();
  return ok({ id: data.id });
}

export async function renameDestination(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = renameDestinationSchema.safeParse({
    id: field(formData, "id"),
    name: field(formData, "name"),
    nameAr: field(formData, "nameAr"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("destinations")
    .update({ name: parsed.data.name, name_ar: parsed.data.nameAr })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return refusal(error, "renameDestination");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  return ok(undefined);
}

/**
 * Sets, replaces, or removes a destination image. The old file is deleted after the new path is
 * saved; when the guard refuses, only the new upload is removed, never a file the row still uses.
 */
export async function setDestinationImage(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = setDestinationImageSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { id, path } = parsed.data;

  const { data: current, error: readError } = await guard.supabase
    .from("destinations")
    .select("image_path")
    .eq("id", id)
    .maybeSingle();
  if (readError) return refusal(readError, "setDestinationImage read");
  if (!current) return fail("not_found");

  const { data, error } = await guard.supabase
    .from("destinations")
    .update({ image_path: path })
    .eq("id", id)
    .select("id");
  if (error || data.length === 0) {
    if (path && path !== current.image_path) {
      await removeFiles(guard.supabase, [path], "setDestinationImage");
    }
    return error ? refusal(error, "setDestinationImage") : fail("not_found");
  }

  if (current.image_path && current.image_path !== path) {
    await removeFiles(guard.supabase, [current.image_path], "setDestinationImage");
  }
  revalidateAdmin();
  return ok(undefined);
}

/**
 * Spec 0026: sets or clears the credit of a destination's photo. Refused without a photo (the
 * guard would drop it anyway); the audit log records the change.
 */
export async function setDestinationImageCredit(
  _previous: unknown,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = setDestinationImageCreditSchema.safeParse({
    id: field(formData, "id"),
    credit: field(formData, "credit"),
    creditUrl: field(formData, "creditUrl"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { id, credit, creditUrl } = parsed.data;

  const { data, error } = await guard.supabase
    .from("destinations")
    .update({ image_credit: credit, image_credit_url: creditUrl })
    .eq("id", id)
    .not("image_path", "is", null)
    .select("id");
  if (error) return refusal(error, "setDestinationImageCredit");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  return ok(undefined);
}

// ------------------------------------------------------------------------------- hero image

/** Sets, replaces, or removes the home hero image, with the same file handling as destinations. */
export async function setHeroImage(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = setHeroImageSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const { path } = parsed.data;

  const { data: current, error: readError } = await guard.supabase
    .from("site_settings")
    .select("hero_image_path")
    .maybeSingle();
  if (readError) return refusal(readError, "setHeroImage read");
  if (!current) return fail("not_found");

  const { data, error } = await guard.supabase
    .from("site_settings")
    .update({ hero_image_path: path })
    .eq("id", true)
    .select("id");
  if (error || data.length === 0) {
    if (path && path !== current.hero_image_path) {
      await removeFiles(guard.supabase, [path], "setHeroImage");
    }
    return error ? refusal(error, "setHeroImage") : fail("not_found");
  }

  if (current.hero_image_path && current.hero_image_path !== path) {
    await removeFiles(guard.supabase, [current.hero_image_path], "setHeroImage");
  }
  revalidateAdmin();
  return ok(undefined);
}
