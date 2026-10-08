import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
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
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
  login: AgencyLogin | null;
};

const AGENCY_COLUMNS =
  "id, slug, name, name_ar, disabled_at, disabled_reason, created_at, login:staff_members(user_id, display_name, disabled_at)";

type AgencySelect = {
  id: string;
  slug: string;
  name: string;
  name_ar: string | null;
  disabled_at: string | null;
  disabled_reason: string | null;
  created_at: string;
  login:
    | { user_id: string; display_name: string; disabled_at: string | null }
    | { user_id: string; display_name: string; disabled_at: string | null }[]
    | null;
};

function toAgency(row: AgencySelect): AgencyRow {
  const login = one(row.login);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameAr: row.name_ar,
    disabledAt: row.disabled_at,
    disabledReason: row.disabled_reason,
    createdAt: row.created_at,
    login: login
      ? { userId: login.user_id, displayName: login.display_name, disabledAt: login.disabled_at }
      : null,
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

export type AuditEntityFilter = "agency" | "staff";

export type AuditRow = {
  id: number;
  occurredAt: string;
  actorName: string | null; // the actor's current display name; null for system or deleted
  actorId: string | null;
  actorRole: string; // recorded at the time of the change: admin, agency, or system
  action: string;
  entityType: string;
  entityId: string;
  entityName: string | null;
  oldValue: Json;
  newValue: Json;
};

/** AC-13: newest first, 50 per page, optional entity filter, actor and record names resolved. */
export async function listAudit(supabase: Client, page: number, entity: AuditEntityFilter | null) {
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
  const { data, count, error } = await query;
  if (error) failed("listAudit", error);

  const staffIds = new Set<string>();
  const agencyIds = new Set<string>();
  for (const row of data) {
    if (row.actor_user_id) staffIds.add(row.actor_user_id);
    if (row.entity_type === "staff") staffIds.add(row.entity_id);
    if (row.entity_type === "agency") agencyIds.add(row.entity_id);
  }

  const [staffNames, agencyNames] = await Promise.all([
    staffIds.size
      ? supabase
          .from("staff_members")
          .select("user_id, display_name")
          .in("user_id", [...staffIds])
      : Promise.resolve({ data: [], error: null }),
    agencyIds.size
      ? supabase
          .from("agencies")
          .select("id, name")
          .in("id", [...agencyIds])
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (staffNames.error) failed("listAudit staff names", staffNames.error);
  if (agencyNames.error) failed("listAudit agency names", agencyNames.error);
  const staffName = new Map(staffNames.data.map((s) => [s.user_id, s.display_name]));
  const agencyName = new Map(agencyNames.data.map((a) => [a.id, a.name]));

  const rows: AuditRow[] = data.map((row) => ({
    id: row.id,
    occurredAt: row.occurred_at,
    actorId: row.actor_user_id,
    actorRole: row.actor_role,
    actorName: row.actor_user_id ? (staffName.get(row.actor_user_id) ?? null) : null,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityName:
      row.entity_type === "agency"
        ? (agencyName.get(row.entity_id) ?? null)
        : row.entity_type === "staff"
          ? (staffName.get(row.entity_id) ?? null)
          : null,
    oldValue: row.old_value,
    newValue: row.new_value,
  }));
  return { rows, total: count ?? 0 };
}
