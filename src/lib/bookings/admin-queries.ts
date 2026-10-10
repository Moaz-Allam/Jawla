import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { type BookingStatus, BOOKING_STATUSES } from "./status";

// Admin reads of bookings (spec 0004 AC-19), with the admin's own session: RLS lets only admins
// read bookings and travelers (AC-18). Contacts are personal data: pages show them masked from
// recording and analytics, and never log them.

type Client = SupabaseClient<Database>;

export type AdminBooking = {
  id: string;
  reference: string;
  status: BookingStatus;
  holdExpiresAt: string;
  adults: number;
  children: number;
  totalPiasters: number;
  createdAt: string;
  leadName: string | null;
  email: string | null;
  phone: string | null;
  nationality: string | null;
  detailsErased: boolean;
};

/** Every booking of one departure, newest first. */
export async function departureBookings(
  supabase: Client,
  departureId: string,
): Promise<AdminBooking[]> {
  const { data, error } = await supabase
    .from("bookings")
    .select(
      `id, reference, status, hold_expires_at, adults, children, total_piasters, created_at,
       lead_email, lead_phone, lead_nationality, details_erased_at,
       travelers:booking_travelers(position, full_name)`,
    )
    .eq("departure_id", departureId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new Error(`departureBookings failed (${error.code ?? "unknown"}).`);

  return data.map((row) => ({
    id: row.id,
    reference: row.reference,
    status: (BOOKING_STATUSES as readonly string[]).includes(row.status)
      ? (row.status as BookingStatus)
      : "CHECKOUT_HOLD",
    holdExpiresAt: row.hold_expires_at,
    adults: row.adults,
    children: row.children,
    totalPiasters: row.total_piasters,
    createdAt: row.created_at,
    leadName: row.travelers.find((traveler) => traveler.position === 1)?.full_name ?? null,
    email: row.lead_email,
    phone: row.lead_phone,
    nationality: row.lead_nationality,
    detailsErased: row.details_erased_at !== null,
  }));
}
