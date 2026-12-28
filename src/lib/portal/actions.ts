"use server";

import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { fail } from "@/lib/actions/result";
import { requireStaff } from "@/lib/auth/session";
import { dbError } from "@/lib/db/errors";
import { raiseAlert } from "@/lib/observability/alerts";
import { setSeatsSchema } from "./schemas";

// The agency's one write (spec 0007 AC-6, AC-7): set a departure's total seats through
// `api.agency_set_departure_seats`, which locks the departure, checks it belongs to the caller's
// agency, refuses in a fixed order, and lets the guard and the audit trigger see the change.

export type SeatCounts = { allocated: number; confirmed: number; held: number; available: number };

export type SetSeatsResult =
  | { ok: true; data: SeatCounts }
  | { ok: false; code: string; detail?: Record<string, string | number> };

/** Refusals the page explains; anything else becomes "unexpected" after an alert without data. */
const EXPECTED = new Set([
  "not_found",
  "departure_cancelled",
  "departure_departed",
  "invalid_seats",
  "allocation_below_floor",
  "seats_above_group",
]);

export async function setDepartureSeats(input: unknown): Promise<SetSeatsResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;

  const parsed = setSeatsSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "invalid_seats");

  try {
    const { data, error } = await guard.supabase.schema("api").rpc("agency_set_departure_seats", {
      p_departure_id: parsed.data.departureId,
      p_seats: parsed.data.seats,
    });
    // Customer pages are cached; this also rebuilds the portal (both under `/[locale]`).
    revalidatePublicPages();
    if (error) {
      const known = dbError(error);
      if (known && EXPECTED.has(known.code))
        return { ok: false, code: known.code, detail: known.detail };
      raiseAlert("Portal: a seat save failed unexpectedly", { reason: error.code ?? "unknown" });
      return fail("unexpected");
    }
    const row = data[0];
    if (!row) return fail("not_found");
    return {
      ok: true,
      data: {
        allocated: row.allocated,
        confirmed: row.confirmed,
        held: row.held,
        available: row.available,
      },
    };
  } catch (error) {
    raiseAlert("Portal: a seat save failed unexpectedly", {
      reason: error instanceof Error ? error.name : "unknown",
    });
    return fail("unexpected");
  }
}
