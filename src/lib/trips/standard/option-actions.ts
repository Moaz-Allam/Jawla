"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { slugify } from "@/lib/admin/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { optionRow, optionSchema } from "./option-schemas";

// Admins keep the lists agencies pick from (spec 0031). Nothing is deleted: a trip that uses an item
// keeps it, so an item is switched off instead. The database checks the admin again and audits.

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function refresh() {
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
}

/** Adds an item, or changes one. Live pages keep their text until their trip is published again. */
export async function saveTripOption(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = optionSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "invalid_option_text");
  const row = optionRow(parsed.data);

  if (parsed.data.id === null) {
    const code = slugify(row.label).replaceAll("-", "_").slice(0, 60).replace(/_+$/, "");
    if (code === "") return fail("invalid_option_text");
    const { error } = await guard.supabase.from("trip_options").insert({ ...row, code });
    if (error) return refusal(error, "saveTripOption insert");
  } else {
    const { data, error } = await guard.supabase
      .from("trip_options")
      .update(row)
      .eq("id", parsed.data.id)
      .eq("kind", row.kind)
      .select("id");
    if (error) return refusal(error, "saveTripOption update");
    if (data.length === 0) return fail("not_found");
  }
  refresh();
  return ok(undefined);
}

const switchSchema = z.strictObject({ id: z.uuid(), active: z.boolean() });

export async function setTripOptionActive(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = switchSchema.safeParse(input);
  if (!parsed.success) return fail("not_found");
  const { data, error } = await guard.supabase
    .from("trip_options")
    .update({ is_active: parsed.data.active })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return refusal(error, "setTripOptionActive");
  if (data.length === 0) return fail("not_found");
  refresh();
  return ok(undefined);
}

const answerSchema = z.strictObject({ id: z.uuid(), status: z.enum(["added", "declined"]) });

/** Closes an agency's "not in the list" request. Adding the item itself is a separate step. */
export async function answerOptionRequest(input: unknown): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return fail("not_found");
  const { data, error } = await guard.supabase
    .from("trip_option_requests")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return refusal(error, "answerOptionRequest");
  if (data.length === 0) return fail("not_found");
  refresh();
  return ok(undefined);
}
