import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { formatDepartureDateTime } from "@/lib/departures/time";
import type { MediaRow } from "@/lib/media/types";
import { asVerificationStatus } from "@/lib/verification/queries";
import type { VerificationStatus } from "@/lib/verification/schemas";
import { pageRange } from "./paging";

// Admin reads (spec 0002, AC-13 and the admin lists). They run with the admin's own session, so RLS
// still applies: a non admin calling them simply gets nothing.

type Client = SupabaseClient<Database>;

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function one<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export type AgencyLogin = { userId: string; displayName: string; disabledAt: string | null };

export type AgencyRow = {
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  /** Spec 0005 AC-12: the public title shown under the name. */
  tagline: string | null;
  /** Spec 0006 AC-7: the public profile the admin edits. */
  about: string | null;
  officeArea: string | null;
  foundedYear: number | null;
  logoPath: string | null;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
  login: AgencyLogin | null;
  /** Spec 0006 slice 08b, AC-21: the verification status pill. */
  verificationStatus: VerificationStatus;
};

const AGENCY_COLUMNS =
  "id, slug, name, name_ar, tagline, about, office_area, founded_year, logo_path, disabled_at, disabled_reason, created_at, login:staff_members(user_id, display_name, disabled_at), verification:agency_verifications(status)";

type AgencySelect = {
  id: string;
  slug: string;
  name: string;
  name_ar: string | null;
  tagline: string | null;
  about: string | null;
  office_area: string | null;
  founded_year: number | null;
  logo_path: string | null;
  disabled_at: string | null;
  disabled_reason: string | null;
  created_at: string;
  login:
    | { user_id: string; display_name: string; disabled_at: string | null }
    | { user_id: string; display_name: string; disabled_at: string | null }[]
    | null;
  verification: { status: string } | { status: string }[] | null;
};

function toAgency(row: AgencySelect): AgencyRow {
  const login = one(row.login);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameAr: row.name_ar,
    tagline: row.tagline,
    about: row.about,
    officeArea: row.office_area,
    foundedYear: row.founded_year,
    logoPath: row.logo_path,
    disabledAt: row.disabled_at,
    disabledReason: row.disabled_reason,
    createdAt: row.created_at,
    login: login
      ? { userId: login.user_id, displayName: login.display_name, disabledAt: login.disabled_at }
      : null,
    verificationStatus: asVerificationStatus(one(row.verification)?.status),
  };
}

export async function listAgencies(supabase: Client, page: number) {
  const { from, to } = pageRange(page);
  const { data, count, error } = await supabase
    .from("agencies")
    .select(AGENCY_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, to);
  if (error) failed("listAgencies", error);
  return { rows: (data as AgencySelect[]).map(toAgency), total: count ?? 0 };
}

export async function getAgency(supabase: Client, id: string): Promise<AgencyRow | null> {
  const { data, error } = await supabase
    .from("agencies")
    .select(AGENCY_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) failed("getAgency", error);
  return data ? toAgency(data as AgencySelect) : null;
}

/** Spec 0006 AC-8: an agency's photos and videos in order, for the admin media manager. */
export async function listAgencyMedia(supabase: Client, agencyId: string): Promise<MediaRow[]> {
  const { data, error } = await supabase
    .from("agency_media")
    .select("id, kind, storage_path, poster_path, position, width, height, caption, created_at")
    .eq("agency_id", agencyId)
    .order("position")
    .order("created_at");
  if (error) failed("listAgencyMedia", error);
  return data.map((row) => ({ ...row, kind: row.kind === "video" ? "video" : "photo" }));
}

/** Active agencies that can still get their one login (AC-6). */
export async function agenciesWithoutLogin(supabase: Client) {
  const { data, error } = await supabase
    .from("agencies")
    .select("id, name, login:staff_members(user_id)")
    .is("disabled_at", null)
    .order("name");
  if (error) failed("agenciesWithoutLogin", error);
  return data
    .filter((agency) => one(agency.login) === null)
    .map((agency) => ({ id: agency.id, name: agency.name }));
}

export type StaffRow = {
  userId: string;
  role: "admin" | "agency";
  email: string;
  displayName: string;
  phone: string | null;
  mustChangePassword: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
  agency: { id: string; name: string; disabledAt: string | null } | null;
};

export async function listStaff(supabase: Client, page: number) {
  const { from, to } = pageRange(page);
  const { data, count, error } = await supabase
    .from("staff_members")
    .select(
      "user_id, role, email, display_name, phone, must_change_password, disabled_at, disabled_reason, created_at, agency:agencies(id, name, disabled_at)",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .order("user_id")
    .range(from, to);
  if (error) failed("listStaff", error);
  const rows: StaffRow[] = data.map((row) => ({
    userId: row.user_id,
    role: row.role as StaffRow["role"],
    email: row.email,
    displayName: row.display_name,
    phone: row.phone,
    mustChangePassword: row.must_change_password,
    disabledAt: row.disabled_at,
    disabledReason: row.disabled_reason,
    createdAt: row.created_at,
    agency: row.agency
      ? { id: row.agency.id, name: row.agency.name, disabledAt: row.agency.disabled_at }
      : null,
  }));
  return { rows, total: count ?? 0 };
}

export const AUDIT_ENTITIES = [
  "agency",
  "staff",
  "trip",
  "trip_media",
  "trip_option",
  "destination",
  "agency_contact",
  "agency_payout",
  "departure",
  "booking",
  "payment",
  "refund",
  "site_settings",
  "agency_media",
  "agency_verification",
  "agency_verification_item",
  "settlement",
  // Spec 0016 AC-13: a tourist deleting their own account (actor role `tourist`, no email).
  "tourist",
  // Spec 0022: reviews and agency replies (never their text).
  "review",
  "review_reply",
  // Spec 0033: status, dates, and an admin's reason, never what the customer wrote.
  "custom_request",
  "custom_offer",
] as const;
export type AuditEntityFilter = (typeof AUDIT_ENTITIES)[number];

export type AuditRow = {
  id: number;
  occurredAt: string;
  actorName: string | null; // the actor's current display name; null for system or deleted
  actorId: string | null;
  actorRole: string; // recorded at the time of the change: admin, agency, system, or tourist
  action: string;
  entityType: string;
  entityId: string;
  entityName: string | null;
  oldValue: Json;
  newValue: Json;
};

function valueOf(row: { old_value: Json; new_value: Json }, key: string): string | null {
  for (const side of [row.new_value, row.old_value]) {
    if (side && typeof side === "object" && !Array.isArray(side)) {
      const value = (side as Record<string, Json | undefined>)[key];
      if (typeof value === "string") return value;
    }
  }
  return null;
}

async function namesById(
  supabase: Client,
  table: "staff_members" | "agencies" | "trips" | "destinations",
  ids: Set<string>,
): Promise<Map<string, string>> {
  if (ids.size === 0) return new Map();
  const list = [...ids];
  if (table === "staff_members") {
    const { data, error } = await supabase
      .from("staff_members")
      .select("user_id, display_name")
      .in("user_id", list);
    if (error) failed("listAudit staff names", error);
    return new Map(data.map((s) => [s.user_id, s.display_name]));
  }
  if (table === "trips") {
    const { data, error } = await supabase.from("trips").select("id, title").in("id", list);
    if (error) failed("listAudit trip titles", error);
    return new Map(data.map((t) => [t.id, t.title]));
  }
  const { data, error } = await supabase.from(table).select("id, name").in("id", list);
  if (error) failed(`listAudit ${table} names`, error);
  return new Map(data.map((row) => [row.id, row.name]));
}

/** Each departure's trip and time, for naming departure entries (spec 0004 AC-10). */
async function departuresById(
  supabase: Client,
  ids: Set<string>,
): Promise<Map<string, { tripId: string; departsAt: string }>> {
  if (ids.size === 0) return new Map();
  const { data, error } = await supabase
    .from("departures")
    .select("id, trip_id, departs_at")
    .in("id", [...ids]);
  if (error) failed("listAudit departures", error);
  return new Map(data.map((d) => [d.id, { tripId: d.trip_id, departsAt: d.departs_at }]));
}

/** Each verification item's agency and requirement, for naming item entries (spec 0006 AC-16). */
async function verificationItemsById(
  supabase: Client,
  ids: Set<string>,
): Promise<Map<string, { agencyId: string; requirement: string }>> {
  if (ids.size === 0) return new Map();
  const { data, error } = await supabase
    .from("agency_verification_items")
    .select("id, agency_id, requirement")
    .in("id", [...ids]);
  if (error) failed("listAudit verification items", error);
  return new Map(data.map((i) => [i.id, { agencyId: i.agency_id, requirement: i.requirement }]));
}

/** Booking references for booking, payment, and refund entries (spec 0004 AC-32). */
async function bookingReferences(
  supabase: Client,
  ids: { booking: Set<string>; payment: Set<string>; refund: Set<string> },
): Promise<Map<string, string>> {
  const references = new Map<string, string>();
  if (ids.booking.size > 0) {
    const { data, error } = await supabase
      .from("bookings")
      .select("id, reference")
      .in("id", [...ids.booking]);
    if (error) failed("listAudit booking references", error);
    for (const row of data) references.set(row.id, row.reference);
  }
  for (const table of ["payments", "refunds"] as const) {
    const set = table === "payments" ? ids.payment : ids.refund;
    if (set.size === 0) continue;
    const { data, error } = await supabase
      .from(table)
      .select("id, booking:bookings(reference)")
      .in("id", [...set]);
    if (error) failed(`listAudit ${table} references`, error);
    for (const row of data) if (row.booking) references.set(row.id, row.booking.reference);
  }
  return references;
}

/**
 * Newest first, 50 per page, optional entity filter, actor and subject names resolved (spec 0002
 * AC-13, spec 0003 AC-16, spec 0004 AC-10): the trip title, the parent trip's title for media, the
 * destination name, the agency name for contacts, and the trip title plus Cairo time for
 * departures, the booking reference for bookings, payments, and refunds. A deleted subject falls
 * back to the title it had in the entry.
 */
export async function listAudit(
  supabase: Client,
  page: number,
  entity: AuditEntityFilter | null,
  /** Spec 0006 slice 08b: a verification item is named "agency, requirement label". */
  requirementLabel: (requirement: string) => string = (requirement) => requirement,
  /** Spec 0009 AC-3: only the entries of one booking (its payments, refunds, and settlement). */
  entityIds: string[] | null = null,
) {
  const { from, to } = pageRange(page);
  let query = supabase
    .from("audit_log")
    .select(
      "id, occurred_at, actor_user_id, actor_role, action, entity_type, entity_id, old_value, new_value",
      { count: "exact" },
    )
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);
  if (entity) query = query.eq("entity_type", entity);
  if (entityIds) query = query.in("entity_id", entityIds.length > 0 ? entityIds : ["none"]);
  const { data, count, error } = await query;
  if (error) failed("listAudit", error);

  const staffIds = new Set<string>();
  const agencyIds = new Set<string>();
  const tripIds = new Set<string>();
  const destinationIds = new Set<string>();
  const departureIds = new Set<string>();
  const verificationItemIds = new Set<string>();
  const moneyIds = {
    booking: new Set<string>(),
    payment: new Set<string>(),
    refund: new Set<string>(),
  };
  for (const row of data) {
    if (row.entity_type === "departure") departureIds.add(row.entity_id);
    if (
      row.entity_type === "booking" ||
      row.entity_type === "payment" ||
      row.entity_type === "refund"
    ) {
      moneyIds[row.entity_type].add(row.entity_id);
    }
    if (row.entity_type === "settlement") {
      const bookingId = valueOf(row, "booking_id");
      if (bookingId) moneyIds.booking.add(bookingId);
    }
    if (row.actor_user_id) staffIds.add(row.actor_user_id);
    if (row.entity_type === "staff") staffIds.add(row.entity_id);
    if (
      row.entity_type === "agency" ||
      row.entity_type === "agency_contact" ||
      row.entity_type === "agency_payout" ||
      row.entity_type === "agency_verification"
    ) {
      agencyIds.add(row.entity_id);
    }
    if (row.entity_type === "agency_verification_item") verificationItemIds.add(row.entity_id);
    if (row.entity_type === "trip") tripIds.add(row.entity_id);
    if (row.entity_type === "trip_media") {
      const tripId = valueOf(row, "trip_id");
      if (tripId) tripIds.add(tripId);
    }
    if (row.entity_type === "agency_media") {
      const agencyId = valueOf(row, "agency_id");
      if (agencyId) agencyIds.add(agencyId);
    }
    if (row.entity_type === "destination") destinationIds.add(row.entity_id);
    const destinationId = valueOf(row, "destination_id");
    if (destinationId) destinationIds.add(destinationId);
  }

  const departureInfo = await departuresById(supabase, departureIds);
  for (const info of departureInfo.values()) tripIds.add(info.tripId);
  const verificationItems = await verificationItemsById(supabase, verificationItemIds);
  for (const info of verificationItems.values()) agencyIds.add(info.agencyId);

  const [staffName, agencyName, tripTitle, destinationName, references] = await Promise.all([
    namesById(supabase, "staff_members", staffIds),
    namesById(supabase, "agencies", agencyIds),
    namesById(supabase, "trips", tripIds),
    namesById(supabase, "destinations", destinationIds),
    bookingReferences(supabase, moneyIds),
  ]);

  // Deleted drafts: take the title their own audit entries recorded.
  const goneTrips = [...tripIds].filter((id) => !tripTitle.has(id));
  if (goneTrips.length > 0) {
    const { data: tripEntries, error: tripError } = await supabase
      .from("audit_log")
      .select("entity_id, old_value, new_value")
      .eq("entity_type", "trip")
      .in("entity_id", goneTrips)
      .order("id", { ascending: false });
    if (tripError) failed("listAudit deleted trip titles", tripError);
    for (const entry of tripEntries) {
      const title = valueOf(entry, "title");
      if (title && !tripTitle.has(entry.entity_id)) tripTitle.set(entry.entity_id, title);
    }
  }

  function subject(row: {
    entity_type: string;
    entity_id: string;
    old_value: Json;
    new_value: Json;
  }): string | null {
    switch (row.entity_type) {
      case "agency":
      case "agency_contact":
      case "agency_payout":
      case "agency_verification":
        return agencyName.get(row.entity_id) ?? null;
      case "agency_verification_item": {
        // Items are never deleted, so the item row names its agency and requirement.
        const info = verificationItems.get(row.entity_id);
        if (!info) return null;
        const agency = agencyName.get(info.agencyId);
        return [agency, requirementLabel(info.requirement)].filter(Boolean).join(", ");
      }
      case "staff":
        return staffName.get(row.entity_id) ?? null;
      case "trip":
        return tripTitle.get(row.entity_id) ?? null;
      case "trip_media": {
        const tripId = valueOf(row, "trip_id");
        return tripId ? (tripTitle.get(tripId) ?? null) : null;
      }
      case "agency_media": {
        const agencyId = valueOf(row, "agency_id");
        return agencyId ? (agencyName.get(agencyId) ?? null) : null;
      }
      case "destination":
        return destinationName.get(row.entity_id) ?? valueOf(row, "name");
      case "trip_option":
        return valueOf(row, "label");
      case "departure": {
        const info = departureInfo.get(row.entity_id);
        const title = info ? tripTitle.get(info.tripId) : undefined;
        const when = info?.departsAt ?? valueOf(row, "departs_at");
        const parts = [title, when ? formatDepartureDateTime(when) : null].filter(Boolean);
        return parts.length > 0 ? parts.join(", ") : null;
      }
      case "booking":
      case "payment":
      case "refund":
        return references.get(row.entity_id) ?? null;
      case "settlement": {
        const bookingId = valueOf(row, "booking_id");
        return bookingId ? (references.get(bookingId) ?? null) : null;
      }
      default:
        return null;
    }
  }

  const rows: AuditRow[] = data.map((row) => ({
    id: row.id,
    occurredAt: row.occurred_at,
    actorId: row.actor_user_id,
    actorRole: row.actor_role,
    actorName: row.actor_user_id ? (staffName.get(row.actor_user_id) ?? null) : null,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityName: subject(row),
    oldValue: row.old_value,
    newValue: row.new_value,
  }));
  return {
    rows,
    total: count ?? 0,
    names: { destinations: destinationName, trips: tripTitle, agencies: agencyName },
  };
}
