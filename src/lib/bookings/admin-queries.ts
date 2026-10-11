import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { type BookingStatus, BOOKING_STATUSES } from "./status";

// Admin reads of bookings (spec 0004 AC-19, AC-36), with the admin's own session: RLS lets only
// admins read bookings, travelers, payments, and refunds (AC-18). Contacts are personal data: pages
// show them masked from recording and analytics, and never log them.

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
  cancellationReason: string | null;
  /** Every payment attempt, oldest first: a payment may read failed, then paid (spec 0004). */
  payments: AdminPayment[];
  refunds: AdminRefund[];
};

export type AdminPayment = {
  id: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  paid: { amountPiasters: number; currency: string } | null;
};

export type AdminRefund = {
  id: string;
  status: string;
  reason: string | null;
  amountPiasters: number;
  currency: string;
  createdAt: string;
  refundedAt: string | null;
  manual: boolean;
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
       lead_email, lead_phone, lead_nationality, details_erased_at, cancellation_reason,
       travelers:booking_travelers(position, full_name),
       payments(id, status, created_at, paid_at, failed_at, failure_reason, paid_amount_piasters, paid_currency),
       refunds(id, status, reason, amount_piasters, currency, created_at, refunded_at, created_by, provider_refund_id)`,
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
    cancellationReason: row.cancellation_reason,
    payments: [...row.payments]
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .map((payment) => ({
        id: payment.id,
        status: payment.status,
        createdAt: payment.created_at,
        paidAt: payment.paid_at,
        failedAt: payment.failed_at,
        failureReason: payment.failure_reason,
        paid:
          payment.paid_amount_piasters !== null && payment.paid_currency !== null
            ? { amountPiasters: payment.paid_amount_piasters, currency: payment.paid_currency }
            : null,
      })),
    refunds: [...row.refunds]
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .map((refund) => ({
        id: refund.id,
        status: refund.status,
        reason: refund.reason,
        amountPiasters: refund.amount_piasters,
        currency: refund.currency,
        createdAt: refund.created_at,
        refundedAt: refund.refunded_at,
        // A refund made in XPay's dashboard is recorded with no reason of ours.
        manual: refund.reason === null && refund.provider_refund_id !== null,
      })),
  }));
}
