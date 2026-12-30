import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { type CustomOffer, type CustomRequest, namesIn, offerFromJson, requestOf } from "./queries";
import type { RequestStatus } from "./schemas";

// What an admin reads of custom trips (spec 0033 AC-24), in English. The `api` functions check the admin
// and their second step.

type Client = SupabaseClient<Database>;

export type AdminRequestRow = {
  id: string;
  status: RequestStatus;
  createdAt: string;
  tripDate: string;
  nights: number;
  people: number;
  places: string[];
  /** Null after its account was deleted. */
  customerEmail: string | null;
  agencies: number;
  sent: number;
  drafts: number;
  bookingReference: string | null;
};

export async function adminCustomRequests(
  supabase: Client,
  options: { status: RequestStatus | null; page: number },
): Promise<{ rows: AdminRequestRow[]; total: number }> {
  const { data, error } = await supabase.schema("api").rpc("admin_custom_requests", {
    ...(options.status ? { p_status: options.status } : {}),
    p_page: options.page,
  });
  if (error) throw new Error(`admin_custom_requests failed (${error.code ?? "unknown"}).`);
  return {
    total: Number(data?.[0]?.total_count ?? 0),
    rows: (data ?? []).map((row) => ({
      id: row.request_id,
      status: row.status as RequestStatus,
      createdAt: row.created_at,
      tripDate: row.trip_date,
      nights: row.nights,
      people: row.adults + row.children,
      places: namesIn(row.places, "en").map((place) => place.name),
      customerEmail: row.customer_email as string | null,
      agencies: row.agency_count,
      sent: row.sent_count,
      drafts: row.draft_count,
      bookingReference: row.booking_reference as string | null,
    })),
  };
}

export type AdminRequestAgency = {
  id: string;
  name: string;
  emailedAt: string | null;
  outcome: "won" | "chosen_other" | "closed" | "removed" | null;
  /** Its sent offer, the one an admin may remove; null without one. */
  offerId: string | null;
  drafting: boolean;
  /** The offer as its traveler reads it; null also while its agency is disabled. */
  offer: CustomOffer | null;
};

export type AdminRequest = {
  request: CustomRequest;
  status: RequestStatus;
  createdAt: string;
  closedAt: string | null;
  customerEmail: string | null;
  bookingReference: string | null;
  agencies: AdminRequestAgency[];
};

export async function adminCustomRequest(
  supabase: Client,
  id: string,
): Promise<AdminRequest | null> {
  const { data, error } = await supabase
    .schema("api")
    .rpc("admin_custom_request", { p_request_id: id });
  if (error) throw new Error(`admin_custom_request failed (${error.code ?? "unknown"}).`);
  const row = data?.[0];
  if (!row) return null;
  const offers = new Map(
    ((row.offers ?? []) as unknown[]).flatMap((value) => {
      const offer = offerFromJson(value, "en");
      return offer ? [[offer.id, offer] as const] : [];
    }),
  );
  const agencies = row.agencies as unknown as {
    id: string;
    name: string;
    outcome: AdminRequestAgency["outcome"];
    emailed_at: string | null;
    offer_id: string | null;
    offer_status: string | null;
  }[];
  return {
    request: requestOf(row, "en"),
    status: row.status as RequestStatus,
    createdAt: row.created_at,
    closedAt: row.closed_at as string | null,
    customerEmail: row.customer_email as string | null,
    bookingReference: row.booking_reference as string | null,
    agencies: agencies.map((agency) => ({
      id: agency.id,
      name: agency.name,
      emailedAt: agency.emailed_at,
      outcome: agency.outcome,
      offerId: agency.offer_status === "SENT" ? agency.offer_id : null,
      drafting: agency.offer_status === "DRAFT",
      offer: (agency.offer_id && offers.get(agency.offer_id)) || null,
    })),
  };
}
