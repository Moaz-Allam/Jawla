import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminPayment, AdminRefund } from "@/lib/bookings/admin-queries";
import { type BookingStatus, BOOKING_STATUSES } from "@/lib/bookings/status";
import type { Database } from "@/lib/supabase/database.types";
import type { BookingSearch, PaymentTab, SettlementQuery } from "./operations-params";
import { PAYMENT_TAB_STATUSES } from "./operations-params";
import { PAGE_SIZE, pageRange } from "./paging";

// Admin operations reads (spec 0009 AC-1, AC-3, AC-4, AC-9, AC-10), with the admin's own session:
// row level security lets only admins read bookings, payments, refunds, settlements, and notes, so a
// non admin simply gets nothing. Contacts are personal data: pages mask them from recording and
// analytics, and nothing here logs them.

type Client = SupabaseClient<Database>;

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function asStatus(value: string): BookingStatus {
  return (BOOKING_STATUSES as readonly string[]).includes(value)
    ? (value as BookingStatus)
    : "CHECKOUT_HOLD";
}

// ------------------------------------------------------------------------------- search (AC-1)

export type BookingListRow = {
  id: string;
  reference: string;
  status: BookingStatus;
  expired: boolean;
  tripTitle: string;
  agencyName: string;
  departsAt: string;
  adults: number;
  children: number;
  totalPiasters: number;
  latestPaymentStatus: string | null;
  createdAt: string;
};

export async function searchBookings(
  supabase: Client,
  search: BookingSearch,
): Promise<{ rows: BookingListRow[]; total: number }> {
  const { from } = pageRange(search.page);
  const { data, error } = await supabase.rpc("admin_search_bookings", {
    p_reference: search.reference ?? undefined,
    p_customer: search.customer ?? undefined,
    p_agency_id: search.agency ?? undefined,
    p_trip_id: search.trip ?? undefined,
    p_from: search.from ?? undefined,
    p_to: search.to ?? undefined,
    p_status: search.status ?? undefined,
    p_limit: PAGE_SIZE,
    p_offset: from,
  });
  if (error) failed("searchBookings", error);
  return {
    rows: data.map((row) => ({
      id: row.id,
      reference: row.reference,
      status: asStatus(row.status),
      expired: row.expired,
      tripTitle: row.trip_title,
      agencyName: row.agency_name,
      departsAt: row.departs_at,
      adults: row.adults,
      children: row.children,
      totalPiasters: row.total_piasters,
      latestPaymentStatus: row.latest_payment_status,
      createdAt: row.created_at,
    })),
    total: data[0]?.total_count ?? 0,
  };
}

/** Agencies and trips for the filter selects (the trip list narrowed by the agency on the page). */
export async function filterOptions(supabase: Client) {
  const [agencies, trips] = await Promise.all([
    supabase.from("agencies").select("id, name").order("name"),
    supabase.from("trips").select("id, title, agency_id").neq("status", "private").order("title"),
  ]);
  if (agencies.error) failed("filterOptions agencies", agencies.error);
  if (trips.error) failed("filterOptions trips", trips.error);
  return {
    agencies: agencies.data,
    trips: trips.data.map((trip) => ({ id: trip.id, title: trip.title, agencyId: trip.agency_id })),
  };
}

// ------------------------------------------------------------------------------- detail (AC-3)

export type SettlementView = {
  id: string;
  status: string;
  grossPiasters: number;
  commissionPiasters: number;
  amountPiasters: number;
  eligibleAt: string;
  holdReason: string | null;
  bookingRefundedAt: string | null;
  payoutReference: string | null;
  paidOn: string | null;
};

export type NoteView = { id: string; body: string; author: string | null; createdAt: string };

export type BookingDetail = {
  id: string;
  reference: string;
  status: BookingStatus;
  holdExpiresAt: string;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  /** The admin named by the cancel's audit entry (rule 7), when an admin cancelled. */
  cancelActor: string | null;
  /** `custom`: booked from an offer (spec 0033); it has no editor and no departure page. */
  trip: { id: string; title: string; custom: boolean };
  agency: { id: string; name: string };
  departureId: string;
  departsAt: string;
  adults: number;
  children: number;
  /** Null with one price for the whole group (spec 0033). */
  adultPricePiasters: number | null;
  childPricePiasters: number | null;
  groupPricePiasters: number | null;
  totalPiasters: number;
  /** Spec 0032: the promo code on the booking; Leal pays its discount to the agency. */
  promo: { id: string; code: string; percent: number; discountPiasters: number } | null;
  commissionBps: number;
  freeCancellationHours: number;
  mandatoryFees: { label: string; per: string; amountPiasters: number }[];
  email: string | null;
  phone: string | null;
  nationality: string | null;
  travelers: { position: number; name: string; type: string }[];
  detailsErased: boolean;
  payments: (AdminPayment & { refundReason: string | null })[];
  refunds: AdminRefund[];
  settlement: SettlementView | null;
  notes: NoteView[];
};

type Fee = { label?: unknown; per?: unknown; amount_piasters?: unknown };

/** One booking by reference with everything AC-3 lists, or null (the admin 404). */
export async function bookingDetail(
  supabase: Client,
  reference: string,
): Promise<BookingDetail | null> {
  const { data: row, error } = await supabase
    .from("bookings")
    .select(
      `id, reference, status, hold_expires_at, created_at, confirmed_at, cancelled_at, cancelled_by,
       cancellation_reason, departure_id, departs_at, adults, children, adult_price_piasters,
       child_price_piasters, group_price_piasters, total_piasters, promo_code_id, promo_code, promo_percent, discount_piasters,
       commission_bps, free_cancellation_hours, mandatory_fees,
       lead_email, lead_phone, lead_nationality, details_erased_at,
       trip:trips(id, title, status), agency:agencies(id, name),
       travelers:booking_travelers(position, full_name, type),
       payments(id, status, created_at, paid_at, failed_at, failure_reason, paid_amount_piasters, paid_currency),
       refunds(id, payment_id, status, reason, amount_piasters, currency, created_at, refunded_at, provider_refund_id),
       settlement:settlements(id, status, gross_piasters, commission_piasters, amount_piasters, eligible_at,
         hold_reason, booking_refunded_at, payout_reference, paid_on),
       notes:booking_notes(id, body, created_by, created_at)`,
    )
    .eq("reference", reference)
    .maybeSingle();
  if (error) failed("bookingDetail", error);
  if (!row || !row.trip || !row.agency) return null;

  const authorIds = [...new Set(row.notes.map((note) => note.created_by))];
  const [authors, cancelEntry] = await Promise.all([
    authorIds.length > 0
      ? supabase.from("staff_members").select("user_id, display_name").in("user_id", authorIds)
      : Promise.resolve({ data: [], error: null }),
    row.cancelled_by && row.cancelled_by !== "system"
      ? supabase
          .from("audit_log")
          .select("actor_user_id")
          .eq("entity_type", "booking")
          .eq("entity_id", row.id)
          .like("action", "booking.%_cancelled")
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (authors.error) failed("bookingDetail authors", authors.error);
  if (cancelEntry.error) failed("bookingDetail cancel actor", cancelEntry.error);
  const names = new Map((authors.data ?? []).map((staff) => [staff.user_id, staff.display_name]));
  let cancelActor: string | null = null;
  if (cancelEntry.data?.actor_user_id) {
    const { data: actor } = await supabase
      .from("staff_members")
      .select("display_name")
      .eq("user_id", cancelEntry.data.actor_user_id)
      .maybeSingle();
    cancelActor = actor?.display_name ?? null;
  }

  const settlement = Array.isArray(row.settlement) ? row.settlement[0] : row.settlement;
  const fees = Array.isArray(row.mandatory_fees) ? (row.mandatory_fees as Fee[]) : [];
  return {
    id: row.id,
    reference: row.reference,
    status: asStatus(row.status),
    holdExpiresAt: row.hold_expires_at,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
    cancelledBy: row.cancelled_by,
    cancellationReason: row.cancellation_reason,
    cancelActor,
    trip: { id: row.trip.id, title: row.trip.title, custom: row.trip.status === "private" },
    agency: { id: row.agency.id, name: row.agency.name },
    departureId: row.departure_id,
    departsAt: row.departs_at,
    adults: row.adults,
    children: row.children,
    adultPricePiasters: row.adult_price_piasters,
    childPricePiasters: row.child_price_piasters,
    groupPricePiasters: row.group_price_piasters,
    totalPiasters: row.total_piasters,
    promo:
      row.promo_code_id && row.promo_code && row.promo_percent !== null
        ? {
            id: row.promo_code_id,
            code: row.promo_code,
            percent: row.promo_percent,
            discountPiasters: row.discount_piasters,
          }
        : null,
    commissionBps: row.commission_bps,
    freeCancellationHours: row.free_cancellation_hours,
    mandatoryFees: fees
      .filter((fee) => typeof fee.amount_piasters === "number")
      .map((fee) => ({
        label: String(fee.label ?? ""),
        per: fee.per === "booking" ? "booking" : "person",
        amountPiasters: fee.amount_piasters as number,
      })),
    email: row.lead_email,
    phone: row.lead_phone,
    nationality: row.lead_nationality,
    travelers: [...row.travelers]
      .sort((a, b) => a.position - b.position)
      .map((traveler) => ({
        position: traveler.position,
        name: traveler.full_name,
        type: traveler.type,
      })),
    detailsErased: row.details_erased_at !== null,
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
        refundReason:
          row.refunds.find((refund) => refund.payment_id === payment.id)?.reason ?? null,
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
        manual: refund.reason === null && refund.provider_refund_id !== null,
      })),
    settlement: settlement
      ? {
          id: settlement.id,
          status: settlement.status,
          grossPiasters: settlement.gross_piasters,
          commissionPiasters: settlement.commission_piasters,
          amountPiasters: settlement.amount_piasters,
          eligibleAt: settlement.eligible_at,
          holdReason: settlement.hold_reason,
          bookingRefundedAt: settlement.booking_refunded_at,
          payoutReference: settlement.payout_reference,
          paidOn: settlement.paid_on,
        }
      : null,
    notes: [...row.notes]
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((note) => ({
        id: note.id,
        body: note.body,
        author: names.get(note.created_by) ?? null,
        createdAt: note.created_at,
      })),
  };
}

// ------------------------------------------------------------------------------- payments (AC-4)

export type PaymentCounts = Record<PaymentTab, number>;

export type PaymentListRow = {
  id: string;
  reference: string;
  /** What the checkout asked for. */
  requested: { amountPiasters: number; currency: string };
  /** What the provider reports as paid, once it is paid (admin dashboard plan: two columns). */
  paid: { amountPiasters: number; currency: string } | null;
  provider: string;
  status: string;
  createdAt: string;
  endedAt: string | null;
  failureReason: string | null;
};

export async function paymentCounts(supabase: Client): Promise<PaymentCounts> {
  const { data, error } = await supabase.rpc("admin_payment_counts");
  if (error) failed("paymentCounts", error);
  const row = data[0];
  return {
    all: row?.all_count ?? 0,
    pending: row?.pending ?? 0,
    paid: row?.paid ?? 0,
    failed: row?.failed ?? 0,
    refund_pending: row?.refund_pending ?? 0,
    refunded: row?.refunded ?? 0,
  };
}

/** Newest first, then id, 50 per page; the paid amount when paid, else the requested amount. */
export async function listPayments(
  supabase: Client,
  tab: PaymentTab,
  page: number,
): Promise<{ rows: PaymentListRow[]; total: number }> {
  const { from, to } = pageRange(page);
  let query = supabase
    .from("payments")
    .select(
      "id, provider, status, amount_piasters, currency, paid_amount_piasters, paid_currency, created_at, paid_at, failed_at, failure_reason, booking:bookings(reference)",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
  const statuses = PAYMENT_TAB_STATUSES[tab];
  if (statuses) query = query.in("status", [...statuses]);
  const { data, count, error } = await query;
  if (error) failed("listPayments", error);
  return {
    rows: data.map((row) => ({
      id: row.id,
      reference: row.booking?.reference ?? "",
      requested: { amountPiasters: row.amount_piasters, currency: row.currency },
      paid:
        row.paid_amount_piasters !== null && row.paid_currency !== null
          ? { amountPiasters: row.paid_amount_piasters, currency: row.paid_currency }
          : null,
      provider: row.provider,
      status: row.status,
      createdAt: row.created_at,
      endedAt: row.paid_at ?? row.failed_at,
      failureReason: row.failure_reason,
    })),
    total: count ?? 0,
  };
}

// ------------------------------------------------------------------------------- settlements (AC-9)

export type SettlementListRow = SettlementView & {
  bookingId: string;
  reference: string;
  agencyId: string;
  agencyName: string;
  tripTitle: string;
  departsAt: string;
};

export async function listSettlements(
  supabase: Client,
  query: SettlementQuery,
): Promise<{ rows: SettlementListRow[]; total: number; totalAmountPiasters: number }> {
  const { from } = pageRange(query.page);
  const { data, error } = await supabase.rpc("admin_list_settlements", {
    p_status: query.status === "all" ? undefined : query.status,
    p_agency_id: query.agency ?? undefined,
    p_from: query.from ?? undefined,
    p_to: query.to ?? undefined,
    p_limit: PAGE_SIZE,
    p_offset: from,
  });
  if (error) failed("listSettlements", error);
  // A page past the end has no rows to carry the totals: read them from the first row instead.
  let totals = data[0];
  if (!totals && from > 0) {
    const first = await supabase.rpc("admin_list_settlements", {
      p_status: query.status === "all" ? undefined : query.status,
      p_agency_id: query.agency ?? undefined,
      p_from: query.from ?? undefined,
      p_to: query.to ?? undefined,
      p_limit: 1,
      p_offset: 0,
    });
    if (first.error) failed("listSettlements totals", first.error);
    totals = first.data[0];
  }
  return {
    rows: data.map((row) => ({
      id: row.id,
      bookingId: row.booking_id,
      reference: row.reference,
      agencyId: row.agency_id,
      agencyName: row.agency_name,
      tripTitle: row.trip_title,
      departsAt: row.departs_at,
      status: row.status,
      grossPiasters: row.gross_piasters,
      commissionPiasters: row.commission_piasters,
      amountPiasters: row.amount_piasters,
      eligibleAt: row.eligible_at,
      holdReason: row.hold_reason,
      bookingRefundedAt: row.booking_refunded_at,
      payoutReference: row.payout_reference,
      paidOn: row.paid_on,
    })),
    total: totals?.total_count ?? 0,
    totalAmountPiasters: totals?.total_amount_piasters ?? 0,
  };
}

// ------------------------------------------------------------------------------- audit filter (AC-3)

/** The audit entity ids of one booking: the booking, its payments, refunds, and settlement. */
export async function bookingAuditIds(supabase: Client, reference: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("bookings")
    .select("id, payments(id), refunds(id), settlement:settlements(id)")
    .eq("reference", reference)
    .maybeSingle();
  if (error) failed("bookingAuditIds", error);
  if (!data) return [];
  const settlement = Array.isArray(data.settlement)
    ? data.settlement
    : data.settlement
      ? [data.settlement]
      : [];
  return [
    data.id,
    ...data.payments.map((payment) => payment.id),
    ...data.refunds.map((refund) => refund.id),
    ...settlement.map((row) => row.id),
  ];
}
