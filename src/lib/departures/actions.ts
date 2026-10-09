"use server";

import { revalidatePath } from "next/cache";
import { fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { type DbError, type DbErrorDetail, dbError } from "@/lib/db/errors";
import {
  type CreateDeparturesInput,
  createDeparturesSchema,
  departureIdSchema,
  firstDuplicate,
  type UpdateDepartureInput,
  updateDepartureSchema,
} from "./schemas";

// Departure actions (spec 0004 API surface). Each runs requireAdmin first and writes with the
// admin's own session, so RLS, the guard trigger (floor, cancel and move rules, Cairo time checks),
// and the audit log all apply. Refusals keep the database's detail (the failing date, the floor).

export type DepartureActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; code: string; detail?: DbErrorDetail };

function refusal(
  error: DbError,
  operation: string,
): { ok: false; code: string; detail?: DbErrorDetail } {
  // 23503: the trip does not exist (or this admin cannot see it).
  if (error.code === "23503") return fail("not_found");
  const known = dbError(error);
  if (known) return { ok: false, code: known.code, detail: known.detail };
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function revalidateAdmin() {
  revalidatePath("/admin", "layout");
}

/** AC-2: several Cairo dates at one time and seat count, all or nothing. */
export async function createDepartures(
  input: CreateDeparturesInput,
): Promise<DepartureActionResult<{ count: number }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = createDeparturesSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const duplicate = firstDuplicate(parsed.data.dates);
  if (duplicate) return { ok: false, code: "departure_exists", detail: { date: duplicate } };

  const { data, error } = await guard.supabase.rpc("create_departures", {
    p_trip_id: parsed.data.tripId,
    p_dates: parsed.data.dates,
    p_local_time: parsed.data.time,
    p_seats: parsed.data.seats,
  });
  if (error) return refusal(error, "createDepartures");

  revalidateAdmin();
  return ok({ count: data.length });
}

/** AC-3, AC-4: new date, time, and seats for one departure; the database decides what may change. */
export async function updateDeparture(input: UpdateDepartureInput): Promise<DepartureActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const parsed = updateDepartureSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { error } = await guard.supabase.rpc("update_departure", {
    p_id: parsed.data.id,
    p_local_date: parsed.data.date,
    p_local_time: parsed.data.time,
    p_seats: parsed.data.seats,
  });
  if (error) return refusal(error, "updateDeparture");

  revalidateAdmin();
  return ok(undefined);
}

/** AC-5: cancel a departure with nothing sold or held. Final. */
export async function cancelDeparture(input: { id: string }): Promise<DepartureActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;

  const id = departureIdSchema.safeParse(input?.id);
  if (!id.success) return fail("not_found");

  const { data, error } = await guard.supabase
    .from("departures")
    .update({ status: "cancelled" })
    .eq("id", id.data)
    .select("id");
  if (error) return refusal(error, "cancelDeparture");
  if (data.length === 0) return fail("not_found");

  revalidateAdmin();
  return ok(undefined);
}
