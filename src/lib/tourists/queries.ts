import "server-only";
import { cache } from "react";
import { isTouristClaims } from "@/lib/auth/claims";
import { createClient } from "@/lib/supabase/server";
import { myBookingLabel, type MyBookingLabel } from "./labels";

// Tourist reads (spec 0012 AC-7, AC-8). Always the tourist's OWN session (the cookie client), never
// the secret key: the three `api.my_*` functions decide in Postgres which bookings are theirs (rule 3).

export type TouristSession =
  { status: "anonymous" } | { status: "other" } | { status: "tourist"; email: string | null };

/**
 * Who is on a tourist page: nobody, a tourist (with the confirmed email the list matches, or null
 * when the database no longer counts them as one), or any other session (staff, or a user without
 * the mark), which the tourist pages send to `/staff` (AC-10).
 */
export const getTouristSession = cache(async (): Promise<TouristSession> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims.sub) return { status: "anonymous" };
  if (!isTouristClaims(data.claims)) return { status: "other" };
  const { data: email, error } = await supabase.schema("api").rpc("my_tourist_email");
  if (error) throw new Error(`Reading the tourist email failed (${error.code ?? "unknown"}).`);
  return { status: "tourist", email: email ?? null };
});

export type MyBookingRow = {
  reference: string;
  tripTitle: string;
  agencyName: string;
  agencyNameAr: string | null;
  departsAt: string;
  adults: number;
  children: number;
  totalPiasters: number;
  label: MyBookingLabel;
};

/** AC-7: the signed in tourist's bookings, as `api.my_bookings()` orders and limits them. */
export async function loadMyBookings(now: Date = new Date()): Promise<MyBookingRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("my_bookings");
  if (error) throw new Error(`Reading My bookings failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    reference: row.reference,
    tripTitle: row.trip_title,
    agencyName: row.agency_name,
    agencyNameAr: (row.agency_name_ar as string | null) ?? null,
    departsAt: row.departs_at,
    adults: row.adults,
    children: row.children,
    totalPiasters: row.total_piasters,
    label: myBookingLabel(
      {
        status: row.status,
        departsAt: row.departs_at,
        latestRefundStatus: (row.latest_refund_status as string | null) ?? null,
      },
      now,
    ),
  }));
}

/**
 * AC-8: whether the signed in tourist may VIEW this booking page (their confirmed email and a My
 * bookings state, decided by `api.my_booking_access` under their own session). False for anyone
 * who is not a tourist; never counted toward the failed token limit.
 */
/**
 * Spec 0019: the verified session's user id when it is a tourist session, for the account request
 * writer (service role, which checks the My bookings test again for this user). Null otherwise.
 */
export async function touristUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims.sub;
  return sub && isTouristClaims(data.claims) ? sub : null;
}

export async function touristBookingAccess(reference: string): Promise<boolean> {
  const session = await getTouristSession();
  if (session.status !== "tourist" || !session.email) return false;
  const supabase = await createClient();
  const { data, error } = await supabase
    .schema("api")
    .rpc("my_booking_access", { p_reference: reference });
  if (error) throw new Error(`Checking booking access failed (${error.code ?? "unknown"}).`);
  return data === true;
}
