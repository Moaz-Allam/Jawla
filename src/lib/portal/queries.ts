import "server-only";
import { platform } from "@/config/platform";
import { createClient } from "@/lib/supabase/server";

// Agency portal reads (spec 0007 AC-3 to AC-11): the five `api` functions with the agency's own
// session, so the database decides which agency it is (`my_agency_id()`) and which rows and columns
// it sees. Arguments go in the request body (never `{ get: true }`), so filters stay out of URLs.

async function api() {
  return (await createClient()).schema("api");
}

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

export type AgencyProfileView = {
  name: string;
  nameAr: string | null;
  tagline: string | null;
  officeArea: string | null;
  foundedYear: number | null;
  logoPath: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  contactPerson: string | null;
};

export async function loadPortalProfile(): Promise<AgencyProfileView | null> {
  const { data, error } = await (await api()).rpc("agency_profile");
  if (error) failed("agency_profile", error);
  const row = data[0];
  if (!row) return null;
  return {
    name: row.name,
    nameAr: row.name_ar,
    tagline: row.tagline,
    officeArea: row.office_area,
    foundedYear: row.founded_year,
    logoPath: row.logo_path,
    phone: row.phone,
    whatsapp: row.whatsapp,
    email: row.email,
    contactPerson: row.contact_person,
  };
}

export type PortalTrip = {
  id: string;
  title: string;
  slug: string;
  status: "published" | "unpublished" | "draft";
  destinationName: string;
  pricePiasters: number | null;
  childPricePiasters: number | null;
  childMaxAge: number | null;
  nextDepartsAt: string | null;
};

export async function loadPortalTrips(): Promise<PortalTrip[]> {
  const { data, error } = await (await api()).rpc("agency_trips");
  if (error) failed("agency_trips", error);
  return data.map((row) => ({
    id: row.id,
    title: row.title,
    slug: row.slug,
    status:
      row.status === "published" ? "published" : row.status === "draft" ? "draft" : "unpublished",
    destinationName: row.destination_name,
    pricePiasters: row.price_per_person_piasters,
    childPricePiasters: row.child_price_per_person_piasters,
    childMaxAge: row.child_max_age,
    nextDepartsAt: row.next_departs_at,
  }));
}

export type PortalDeparture = {
  id: string;
  tripId: string;
  tripTitle: string;
  /** Spec 0033: set on a booked custom trip, whose page is `/portal/custom-trips/<request>`. */
  customRequestId: string | null;
  departsAt: string;
  status: "scheduled" | "cancelled";
  allocated: number;
  confirmed: number;
  held: number;
  available: number;
  departed: boolean;
  bookingCount: number;
};

export type Page<T> = {
  rows: T[];
  total: number;
  page: number;
  lastPage: number;
  outOfRange: boolean;
};

type DepartureQuery = { tripId?: string | null; past?: boolean; departureId?: string | null };

async function departuresCall(query: DepartureQuery, limit: number, offset: number) {
  const { data, error } = await (
    await api()
  ).rpc("agency_departures", {
    p_trip_id: query.tripId ?? undefined,
    p_past: query.past ?? false,
    p_departure_id: query.departureId ?? undefined,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) failed("agency_departures", error);
  return data;
}

function toDeparture(row: Awaited<ReturnType<typeof departuresCall>>[number]): PortalDeparture {
  return {
    id: row.id,
    tripId: row.trip_id,
    tripTitle: row.trip_title,
    customRequestId: row.custom_request_id as string | null,
    departsAt: row.departs_at,
    status: row.status === "cancelled" ? "cancelled" : "scheduled",
    allocated: row.allocated_seats,
    confirmed: row.confirmed_seats,
    held: row.held_seats,
    available: row.available_seats,
    departed: row.departed,
    bookingCount: row.booking_count,
  };
}

/**
 * One page of rows plus the total (a window count on every row). An empty page above 1 reads the
 * total with one more small call so the page can redirect to the last page (AC-5, AC-8).
 */
async function paged<R extends { total_count: number }>(
  call: (limit: number, offset: number) => Promise<R[]>,
  page: number,
  size: number,
): Promise<{ rows: R[]; total: number; page: number; lastPage: number; outOfRange: boolean }> {
  const rows = await call(size, (page - 1) * size);
  let total = Number(rows[0]?.total_count ?? 0);
  if (rows.length === 0 && page > 1) total = Number((await call(1, 0))[0]?.total_count ?? 0);
  const lastPage = Math.max(1, Math.ceil(total / size));
  return { rows, total, page, lastPage, outOfRange: page > lastPage };
}

export async function loadPortalDepartures(
  query: DepartureQuery,
  page: number,
  size: number = platform.portalPageSize,
): Promise<Page<PortalDeparture>> {
  const result = await paged((limit, offset) => departuresCall(query, limit, offset), page, size);
  return { ...result, rows: result.rows.map(toDeparture) };
}

/** One departure the agency can see (for the bookings filter chip), or null. */
export async function loadPortalDeparture(departureId: string): Promise<PortalDeparture | null> {
  const rows = await departuresCall({ departureId }, 1, 0);
  return rows[0] ? toDeparture(rows[0]) : null;
}

export type PortalBooking = {
  reference: string;
  tripId: string;
  tripTitle: string;
  /** Spec 0033: set on a booked custom trip, whose page is `/portal/custom-trips/<request>`. */
  customRequestId: string | null;
  departureId: string;
  departsAt: string;
  adults: number;
  children: number;
  status: string;
  confirmedAt: string | null;
  /** Null outside the contact window (AC-9). */
  leadName: string | null;
  leadPhone: string | null;
  /** Spec 0034: the add-ons bought (words only), how the booking joins, and its pickup hotel (AC-9 window). */
  addOns: { label: string; labelAr: string }[];
  joinsBy: "meeting" | "hotel" | null;
  hotelName: string | null;
  /** Spec 0035: the city these travelers start from (a code of `lists.cities`), on a trip with several. */
  departureCity: string | null;
};

/** Spec 0034: the add-on words the database returns; anything malformed is left out. */
function addOnLabels(value: unknown): { label: string; labelAr: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const row = item as Record<string, unknown> | null;
    return row && typeof row.label === "string" && typeof row.label_ar === "string"
      ? [{ label: row.label, labelAr: row.label_ar }]
      : [];
  });
}

export type BookingQuery = {
  view: "upcoming" | "past" | "recent";
  tripId?: string | null;
  departureId?: string | null;
  reference?: string | null;
};

async function bookingsCall(query: BookingQuery, limit: number, offset: number) {
  const { data, error } = await (
    await api()
  ).rpc("agency_bookings", {
    p_view: query.view,
    p_trip_id: query.tripId ?? undefined,
    p_departure_id: query.departureId ?? undefined,
    p_reference: query.reference ?? undefined,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) failed("agency_bookings", error);
  return data;
}

export async function loadPortalBookings(
  query: BookingQuery,
  page: number,
  size: number = platform.portalPageSize,
): Promise<Page<PortalBooking>> {
  const result = await paged((limit, offset) => bookingsCall(query, limit, offset), page, size);
  return {
    ...result,
    rows: result.rows.map((row) => ({
      reference: row.reference,
      tripId: row.trip_id,
      tripTitle: row.trip_title,
      customRequestId: row.custom_request_id as string | null,
      departureId: row.departure_id,
      departsAt: row.departs_at,
      adults: row.adults,
      children: row.children,
      status: row.status,
      confirmedAt: row.confirmed_at,
      leadName: row.lead_name,
      leadPhone: row.lead_phone,
      addOns: addOnLabels(row.add_ons),
      joinsBy: row.joins_by === "meeting" || row.joins_by === "hotel" ? row.joins_by : null,
      hotelName: row.hotel_name,
      departureCity: row.departure_city ?? null,
    })),
  };
}
