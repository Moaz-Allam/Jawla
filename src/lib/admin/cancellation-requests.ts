import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CancellationRequestStatus } from "@/lib/bookings/booking-page";
import type { Database } from "@/lib/supabase/database.types";

// Admin reads of tourist cancellation requests (spec 0019 AC-14). Always the admin's own session:
// row level security lets only admins read the table. The reason is the tourist's own words and
// renders escaped (rule 11).

type Client = SupabaseClient<Database>;

export type BookingRequest = {
  id: string;
  status: CancellationRequestStatus;
  reason: string;
  /** `link`: the email link (anyone it was forwarded to); `browser`: the browser that booked. */
  via: "link" | "browser" | "account";
  createdAt: string;
  decidedAt: string | null;
  declineNote: string | null;
};

export type PendingRequest = {
  id: string;
  reference: string;
  tripTitle: string;
  departsAt: string;
  createdAt: string;
};

/** Every request on one booking, newest first (at most 3). */
export async function bookingRequests(
  supabase: Client,
  bookingId: string,
): Promise<BookingRequest[]> {
  const { data, error } = await supabase
    .from("cancellation_requests")
    .select("id, status, reason, via, created_at, decided_at, decline_note")
    .eq("booking_id", bookingId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`bookingRequests failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    id: row.id,
    status: row.status as CancellationRequestStatus,
    reason: row.reason,
    via: row.via === "account" || row.via === "browser" ? row.via : "link",
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    declineNote: row.decline_note,
  }));
}

/** The open requests, oldest first (the one waiting longest on top). */
export async function pendingRequests(supabase: Client, limit = 50): Promise<PendingRequest[]> {
  const { data, error } = await supabase
    .from("cancellation_requests")
    .select("id, created_at, booking:bookings(reference, departs_at, trip:trips(title))")
    .eq("status", "PENDING")
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(`pendingRequests failed (${error.code ?? "unknown"}).`);
  return (data ?? []).flatMap((row) =>
    row.booking
      ? [
          {
            id: row.id,
            reference: row.booking.reference,
            tripTitle: row.booking.trip?.title ?? "",
            departsAt: row.booking.departs_at,
            createdAt: row.created_at,
          },
        ]
      : [],
  );
}

/**
 * The references among `references` that have an open request (security review 2026-12-10: the
 * settlements page flags them, so a payout is not processed while a tourist waits for an answer).
 */
export async function openRequestReferences(
  supabase: Client,
  references: readonly string[],
): Promise<Set<string>> {
  if (references.length === 0) return new Set();
  const { data, error } = await supabase
    .from("cancellation_requests")
    .select("booking:bookings!inner(reference)")
    .eq("status", "PENDING")
    .in("booking.reference", [...references]);
  if (error) throw new Error(`openRequestReferences failed (${error.code ?? "unknown"}).`);
  return new Set((data ?? []).flatMap((row) => (row.booking ? [row.booking.reference] : [])));
}

export type CancelledDepartureBooking = {
  id: string;
  reference: string;
  departsAt: string;
  tripTitle: string;
  agencyName: string;
};

/**
 * Owner 2026-12-11 (security review): confirmed bookings whose departure was cancelled, oldest
 * departure first. They never complete and their settlements are never paid until an admin cancels
 * and refunds them, so this list is the record whatever happened to the alert email.
 */
export async function bookingsOnCancelledDepartures(
  supabase: Client,
): Promise<CancelledDepartureBooking[]> {
  const { data, error } = await supabase
    .schema("api")
    .rpc("admin_bookings_on_cancelled_departures");
  if (error) {
    throw new Error(`bookingsOnCancelledDepartures failed (${error.code ?? "unknown"}).`);
  }
  return data.map((row) => ({
    id: row.id,
    reference: row.reference,
    departsAt: row.departs_at,
    tripTitle: row.trip_title,
    agencyName: row.agency_name,
  }));
}
