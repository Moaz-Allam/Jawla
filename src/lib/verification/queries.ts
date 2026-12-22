import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { VerificationItem } from "./logic";
import { VERIFICATION_STATUSES, type VerificationStatus } from "./schemas";

// Admin reads for the Verification section (spec 0006 slice 08b, AC-15, AC-19). They run with the
// admin's own session: row level security returns nothing to anyone else.

type Client = SupabaseClient<Database>;

export type VerificationRecord = {
  status: VerificationStatus;
  notes: string | null;
  /** Owner 2026-12-22: Approved through "Approve without checks". */
  approvedWithoutChecks: boolean;
  updatedAt: string;
  items: VerificationItem[];
};

function failed(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

/** A stored status as the app's type; an unknown value (never expected) reads as Pending. */
export function asVerificationStatus(value: string | null | undefined): VerificationStatus {
  return VERIFICATION_STATUSES.find((status) => status === value) ?? "pending";
}

/** The agency's record and items, or null when there is no record (or the caller is not an admin). */
export async function getVerification(
  supabase: Client,
  agencyId: string,
): Promise<VerificationRecord | null> {
  const [record, items] = await Promise.all([
    supabase
      .from("agency_verifications")
      .select("status, notes, approved_without_checks, updated_at")
      .eq("agency_id", agencyId)
      .maybeSingle(),
    supabase
      .from("agency_verification_items")
      .select("id, requirement, value, document_path, checked_at")
      .eq("agency_id", agencyId),
  ]);
  if (record.error) failed("getVerification", record.error);
  if (items.error) failed("getVerification items", items.error);
  if (!record.data) return null;
  return {
    status: asVerificationStatus(record.data.status),
    notes: record.data.notes,
    approvedWithoutChecks: record.data.approved_without_checks,
    updatedAt: record.data.updated_at,
    items: items.data.map((item) => ({
      id: item.id,
      requirement: item.requirement,
      value: item.value,
      documentPath: item.document_path,
      checkedAt: item.checked_at,
    })),
  };
}

/** AC-19: confirmed bookings of this agency that have not departed yet (Suspended keeps them). */
export async function upcomingConfirmedBookings(
  supabase: Client,
  agencyId: string,
  now: Date = new Date(),
): Promise<number> {
  const { count, error } = await supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("agency_id", agencyId)
    .eq("status", "CONFIRMED")
    .gt("departs_at", now.toISOString());
  if (error) failed("upcomingConfirmedBookings", error);
  return count ?? 0;
}
