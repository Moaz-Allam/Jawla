"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireListingEditor } from "@/lib/auth/session";
import { type DbError, type DbErrorDetail, dbError } from "@/lib/db/errors";
import { pingTripPagesById } from "@/lib/seo/indexnow-pages";
import { alertConfirmedBookingsOfCancelledDeparture } from "./cancel-alerts";
import {
  type CreateDeparturesInput,
  createDeparturesSchema,
  datePricePiasters,
  departureIdSchema,
  firstDuplicate,
  type UpdateDepartureInput,
  updateDepartureSchema,
} from "./schemas";
import { cairoParts } from "./time";

// Departure actions (spec 0004 API surface). Each checks the caller first (an admin, or since the
// owner's 2026-12-11 decision an agency login for its own trips) and writes with the caller's own
// session, so RLS, the guard trigger (floor, cancel and move rules, Cairo time checks), and the audit
// log all apply. Refusals keep the database's detail (the failing date, the floor).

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
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
}

/** AC-2: several Cairo dates at one time, seat count, and (spec 0024) optional prices, all or nothing. */
export async function createDepartures(
  input: CreateDeparturesInput,
): Promise<DepartureActionResult<{ count: number }>> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const parsed = createDeparturesSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const duplicate = firstDuplicate(parsed.data.dates);
  if (duplicate) return { ok: false, code: "departure_exists", detail: { date: duplicate } };

  // Spec 0031: a standard trip's page tells the whole day from one leaving time, so its new dates use
  // that time whatever the browser sent.
  const { data: trip, error: tripError } = await guard.supabase
    .from("trips")
    .select("start:answers->>start")
    .eq("id", parsed.data.tripId)
    .maybeSingle();
  if (tripError) return refusal(tripError, "createDepartures trip");

  const { data, error } = await guard.supabase.rpc("create_departures", {
    p_trip_id: parsed.data.tripId,
    p_dates: parsed.data.dates,
    p_local_time: trip?.start ?? parsed.data.time,
    p_seats: parsed.data.seats,
    p_adult_price: datePricePiasters(parsed.data.adultPriceEgp),
    p_child_price: datePricePiasters(parsed.data.childPriceEgp),
  });
  if (error) return refusal(error, "createDepartures");

  revalidateAdmin();
  // SEO and GEO plan §10: new dates (and their prices) change the public trip page.
  await pingTripPagesById(guard.supabase, { tripId: parsed.data.tripId });
  return ok({ count: data.length });
}

/** AC-3, AC-4: new date, time, seats, and (spec 0024) prices for one departure; the database decides what may change. */
export async function updateDeparture(input: UpdateDepartureInput): Promise<DepartureActionResult> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const parsed = updateDepartureSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  // Spec 0031: a standard trip's date keeps its own time or takes the form's, never another one.
  const { data: before, error: readError } = await guard.supabase
    .from("departures")
    .select("departs_at, trip:trips!inner(start:answers->>start)")
    .eq("id", parsed.data.id)
    .maybeSingle();
  if (readError) return refusal(readError, "updateDeparture read");
  const own = before ? cairoParts(before.departs_at).time : null;
  const time =
    before?.trip.start && parsed.data.time !== own ? before.trip.start : parsed.data.time;

  const { error } = await guard.supabase.rpc("update_departure", {
    p_id: parsed.data.id,
    p_local_date: parsed.data.date,
    p_local_time: time,
    p_seats: parsed.data.seats,
    // Spec 0024: empty prices follow the trip again (allowed with holds and bookings; they keep
    // the prices they were held at).
    p_adult_price: datePricePiasters(parsed.data.adultPriceEgp),
    p_child_price: datePricePiasters(parsed.data.childPriceEgp),
  });
  if (error) return refusal(error, "updateDeparture");

  revalidateAdmin();
  await pingTripPagesById(guard.supabase, { departureId: parsed.data.id });
  return ok(undefined);
}

/**
 * AC-5: cancel a departure. Final. Owner 2026-12-11: allowed with bookings too; every booking still
 * confirmed alerts the team, who cancel it with a full refund. Returns how many were alerted.
 */
export async function cancelDeparture(input: {
  id: string;
}): Promise<DepartureActionResult<{ confirmedBookings: number }>> {
  const guard = await requireListingEditor();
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

  const confirmedBookings = await alertConfirmedBookingsOfCancelledDeparture(
    id.data,
    guard.staff.role === "admin" ? "admin" : "agency",
  );
  revalidateAdmin();
  await pingTripPagesById(guard.supabase, { departureId: id.data });
  return ok({ confirmedBookings });
}
