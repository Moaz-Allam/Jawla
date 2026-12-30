"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireAdmin } from "@/lib/auth/session";
import { type DbError, dbErrorCode } from "@/lib/db/errors";
import { cairoDayEnd, cairoDayStart } from "./cairo-dates";
import { promoCodeSchema } from "./schemas";

// Admin promo code writes (spec 0032 AC-1). Each runs requireAdmin first and writes with the
// admin's own session, so RLS, the guard (code and percent lock after a paid use, no deletes) and
// the audit log all name the real admin (rule 7).

function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const code = dbErrorCode(error);
  if (code) return fail(code);
  if (error.code === "23505") return fail("promo_code_taken");
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function refresh() {
  revalidatePath("/admin/promo-codes", "layout");
}

/** Creates a code or changes one, with the agencies or trips it is limited to. */
export async function savePromoCode(input: unknown): Promise<ActionResult<{ id: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = promoCodeSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "invalid_promo_code");
  const form = parsed.data;
  const row = {
    label: form.label,
    code: form.code,
    percent: form.percent,
    starts_at: cairoDayStart(form.startsOn),
    ends_at: form.endsOn === null ? null : cairoDayEnd(form.endsOn),
    max_discount_piasters: form.maxDiscountEgp === null ? null : form.maxDiscountEgp * 100,
    first_booking_only: form.firstBookingOnly,
    scope: form.scope,
    status: form.id === null ? "active" : form.status,
  };
  const supabase = guard.supabase;

  let id = form.id;
  if (id === null) {
    const { data, error } = await supabase.from("promo_codes").insert(row).select("id").single();
    if (error) return refusal(error, "savePromoCode insert");
    id = data.id;
  } else {
    const { data, error } = await supabase
      .from("promo_codes")
      .update(row)
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) return refusal(error, "savePromoCode update");
    if (!data) return fail("not_found");
  }

  // Targets: only what changed is written (each addition and removal is audited). New ones go in
  // before old ones come out, so a code limited to agencies or trips is never briefly open to all.
  const wanted: { promo_code_id: string; agency_id: string | null; trip_id: string | null }[] =
    form.scope === "agencies"
      ? form.agencyIds.map((agency) => ({ promo_code_id: id, agency_id: agency, trip_id: null }))
      : form.scope === "trips"
        ? form.tripIds.map((trip) => ({ promo_code_id: id, agency_id: null, trip_id: trip }))
        : [];
  const current = await supabase
    .from("promo_code_targets")
    .select("id, agency_id, trip_id")
    .eq("promo_code_id", id);
  if (current.error) return refusal(current.error, "savePromoCode targets read");
  const key = (t: { agency_id: string | null; trip_id: string | null }) =>
    t.agency_id ? `a:${t.agency_id}` : `t:${t.trip_id}`;
  const have = new Set((current.data ?? []).map(key));
  const keep = new Set(wanted.map(key));
  const added = wanted.filter((t) => !have.has(key(t)));
  const gone = (current.data ?? []).filter((t) => !keep.has(key(t))).map((t) => t.id);
  if (added.length > 0) {
    const inserted = await supabase.from("promo_code_targets").insert(added);
    if (inserted.error) return refusal(inserted.error, "savePromoCode targets insert");
  }
  if (gone.length > 0) {
    const removed = await supabase.from("promo_code_targets").delete().in("id", gone);
    if (removed.error) return refusal(removed.error, "savePromoCode targets delete");
  }

  refresh();
  return ok({ id });
}

/** Pause, activate again, or archive a code; bookings already paid keep their price. */
export async function setPromoStatus(input: {
  id: string;
  status: "active" | "paused" | "archived";
}): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  if (!["active", "paused", "archived"].includes(input?.status))
    return fail("invalid_promo_status");
  const { data, error } = await guard.supabase
    .from("promo_codes")
    .update({ status: input.status })
    .eq("id", String(input?.id ?? ""))
    .select("id")
    .maybeSingle();
  if (error) return refusal(error, "setPromoStatus");
  if (!data) return fail("not_found");
  refresh();
  return ok(undefined);
}
