import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pageRange } from "@/lib/admin/paging";
import type { MediaRow } from "@/lib/media/types";
import type { Database } from "@/lib/supabase/database.types";
import type { ExtraCost, ItineraryStep } from "./schemas";
import type { PhotoBox } from "./standard/lists";
import type { StoredPage } from "./standard/page";

// Trip reads (spec 0003). Every loader names its columns, embeds included: anon has column grants
// only, so `select *` fails for it by design. The page loader takes a client, so the public page
// passes the cookie free anonymous client and the admin preview passes the admin's session.

type Client = SupabaseClient<Database>;

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

export type TripStatus = "draft" | "published" | "unpublished";

// ------------------------------------------------------------------------------ the trip page

const TRIP_PAGE_COLUMNS = `
  id, slug, title, title_ar, summary, summary_ar, description, description_ar, price_per_person_piasters,
  child_price_per_person_piasters, child_max_age,
  duration_hours, duration_days, duration_nights,
  incl_transport, incl_guide, incl_meals, incl_accommodation, incl_equipment, incl_entry_tickets,
  included_other, not_included_other, notes, itinerary, extra_costs, pickup_area, pickup_instructions,
  departure_location, transport_to_destination, transport_at_destination, meeting_point_map_url,
  audience, min_age,
  status, published_at, updated_at, standard, page, group_max, group_min,
  agency:agencies!inner(id, slug, name, name_ar, logo_path, about, office_area, founded_year, verified_at),
  destination:destinations!inner(id, slug, name, name_ar),
  media:trip_media(id, kind, storage_path, poster_path, position, width, height, caption, created_at, slot, review, on_page)
`;

/** A trip's photo or video row: the shape agency media share, plus the form's box (spec 0031). */
export type TripMedia = MediaRow & {
  slot: PhotoBox | null;
  review: "pending" | "approved" | "rejected";
  /** It belongs to the live page (kept by the database). */
  on_page: boolean;
};

export type TripPage = {
  id: string;
  slug: string;
  title: string;
  /** Spec 0018 AC-11, AC-12: optional Arabic text for Arabic pages (`tripText`). */
  title_ar: string | null;
  summary: string | null;
  summary_ar: string | null;
  description: string | null;
  description_ar: string | null;
  price_per_person_piasters: number | null;
  /** Spec 0004 AC-8: optional child price and the oldest child age, set together. */
  child_price_per_person_piasters: number | null;
  child_max_age: number | null;
  duration_hours: number | null;
  duration_days: number | null;
  duration_nights: number | null;
  incl_transport: "included" | "not_included" | null;
  incl_guide: "included" | "not_included" | null;
  incl_meals: "included" | "not_included" | null;
  incl_accommodation: "included" | "not_included" | null;
  incl_equipment: "included" | "not_included" | null;
  incl_entry_tickets: "included" | "not_included" | null;
  included_other: string[];
  not_included_other: string[];
  /** Spec 0025: highlighted notes, in the agency's order. */
  notes: string[];
  itinerary: ItineraryStep[];
  extra_costs: ExtraCost[];
  pickup_area: string | null;
  pickup_instructions: string | null;
  /** Owner 2026-12-21: transport details and the meeting point's Google Maps link. */
  departure_location: string | null;
  transport_to_destination: string | null;
  transport_at_destination: string | null;
  meeting_point_map_url: string | null;
  /** Owner 2026-12-21: who the trip suits (`AUDIENCE_VALUES`) and the youngest age allowed. */
  audience: string[];
  min_age: number | null;
  status: TripStatus;
  published_at: string | null;
  updated_at: string;
  /** Spec 0031: made or published with the standard form; `page` is its text, once published. */
  standard: boolean;
  page: StoredPage | null;
  group_max: number | null;
  group_min: number | null;
  agency: {
    id: string;
    slug: string;
    name: string;
    name_ar: string | null;
    logo_path: string | null;
    about: string | null;
    office_area: string | null;
    founded_year: number | null;
    /** Spec 0006 slice 08b, AC-18: the mark in the agency block; never displayed as a date. */
    verified_at: string | null;
  };
  destination: { id: string; slug: string; name: string; name_ar: string | null };
  media: TripMedia[];
};

/**
 * One trip for the public page (anonymous client: RLS shows only published trips of active agencies)
 * or the admin preview (admin session: any status). Null when the caller cannot see it.
 */
export async function loadTripPage(
  supabase: Client,
  by: { slug: string } | { id: string },
): Promise<TripPage | null> {
  let query = supabase.from("trips").select(TRIP_PAGE_COLUMNS);
  query = "slug" in by ? query.eq("slug", by.slug) : query.eq("id", by.id);
  const { data, error } = await query.maybeSingle();
  if (error) failed("loadTripPage", error);
  if (!data) return null;
  const row = data as unknown as TripPage;
  return {
    ...row,
    duration_hours: row.duration_hours === null ? null : Number(row.duration_hours),
    // Row level security already does this for tourists; staff sessions read every photo.
    media: row.media.filter((item) => item.review === "approved" && item.on_page),
  };
}

// ------------------------------------------------------------------------------ admin

export type AdminTripRow = {
  id: string;
  title: string;
  slug: string;
  status: TripStatus;
  /** Owner 2026-12-11: an admin hid it; its agency cannot publish it again. */
  hiddenByAdmin: boolean;
  updatedAt: string;
  agency: { id: string; name: string; disabledAt: string | null };
  destination: { name: string };
};

export type TripFilters = { agencyId: string | null; status: TripStatus | null };

/** AC-8: newest change first, 50 per page, filterable by agency and status. */
export async function listTrips(supabase: Client, page: number, filters: TripFilters) {
  const { from, to } = pageRange(page);
  let query = supabase
    .from("trips")
    .select(
      "id, title, slug, status, hidden_by_admin, updated_at, agency:agencies!inner(id, name, disabled_at), destination:destinations!inner(name)",
      { count: "exact" },
    )
    // Spec 0033: a custom trip is one customer's booking, shown on the booking's own page.
    .neq("status", "private")
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
  if (filters.agencyId) query = query.eq("agency_id", filters.agencyId);
  if (filters.status) query = query.eq("status", filters.status);
  const { data, count, error } = await query;
  if (error) failed("listTrips", error);
  const rows: AdminTripRow[] = data.map((row) => ({
    id: row.id,
    title: row.title,
    slug: row.slug,
    status: row.status as TripStatus,
    hiddenByAdmin: row.hidden_by_admin,
    updatedAt: row.updated_at,
    agency: { id: row.agency.id, name: row.agency.name, disabledAt: row.agency.disabled_at },
    destination: { name: row.destination.name },
  }));
  return { rows, total: count ?? 0 };
}

export type TripEditorData = TripPage & {
  first_published_at: string | null;
  agency_disabled_at: string | null;
  /** Spec 0005 AC-10. */
  is_featured: boolean;
  /** Owner 2026-12-11. */
  unlimited_seats: boolean;
  hidden_by_admin: boolean;
};

/** Everything the editor needs, read with the caller's session (an admin, or the trip's agency). */
export async function getTripForEditor(
  supabase: Client,
  id: string,
): Promise<TripEditorData | null> {
  const { data, error } = await supabase
    .from("trips")
    .select(
      `${TRIP_PAGE_COLUMNS}, first_published_at, is_featured, unlimited_seats, hidden_by_admin, agency_state:agencies!inner(disabled_at)`,
    )
    .eq("id", id)
    .neq("status", "private")
    .maybeSingle();
  if (error) failed("getTripForEditor", error);
  if (!data) return null;
  const row = data as unknown as TripPage & {
    first_published_at: string | null;
    is_featured: boolean;
    unlimited_seats: boolean;
    hidden_by_admin: boolean;
    agency_state: { disabled_at: string | null };
  };
  const { agency_state: agencyState, ...trip } = row;
  return {
    ...trip,
    duration_hours: trip.duration_hours === null ? null : Number(trip.duration_hours),
    agency_disabled_at: agencyState.disabled_at,
  };
}

export async function listDestinations(supabase: Client) {
  const { data, error } = await supabase
    .from("destinations")
    .select("id, slug, name")
    .order("name");
  if (error) failed("listDestinations", error);
  return data;
}

/** Agencies a trip can be created for (AC-2: active only). */
export async function activeAgencies(supabase: Client) {
  const { data, error } = await supabase
    .from("agencies")
    .select("id, name")
    .is("disabled_at", null)
    .order("name");
  if (error) failed("activeAgencies", error);
  return data;
}

/** Every agency, for the trips list filter. */
export async function agencyOptions(supabase: Client) {
  const { data, error } = await supabase.from("agencies").select("id, name").order("name");
  if (error) failed("agencyOptions", error);
  return data;
}
