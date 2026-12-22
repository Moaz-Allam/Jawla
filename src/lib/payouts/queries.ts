import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { isPayoutMethod, type PayoutDetails } from "./view";

// Spec 0028 reads, all through api.payout_details() with the staff member's own session: the
// database gives an admin every agency and an agency login only its own.

type Client = SupabaseClient<Database>;

type Row = Database["api"]["Functions"]["payout_details"]["Returns"][number];

function toDetails(row: Row): PayoutDetails {
  if (!isPayoutMethod(row.method)) throw new Error("Unknown payout method in the database.");
  return {
    agencyId: row.agency_id,
    method: row.method,
    // Null for InstaPay and Vodafone Cash (generated types never mark function columns nullable).
    provider: (row.provider as string | null) ?? null,
    accountName: row.account_name,
    account: row.account,
    savedAt: row.saved_at,
    isFirst: row.is_first,
  };
}

async function read(
  supabase: Client,
  args: { p_agency_id?: string; p_history?: boolean },
): Promise<PayoutDetails[]> {
  const { data, error } = await supabase.schema("api").rpc("payout_details", args);
  if (error) throw new Error(`payout_details failed (${error.code ?? "unknown"}).`);
  return data.map(toDetails);
}

/** One agency's details in use (its own login or an admin), or null before the required step. */
export async function payoutDetailsOf(
  supabase: Client,
  agencyId: string,
): Promise<PayoutDetails | null> {
  return (await read(supabase, { p_agency_id: agencyId }))[0] ?? null;
}

/** Admin: the details in use of every agency that has any, by agency id. */
export async function payoutDetailsByAgency(supabase: Client): Promise<Map<string, PayoutDetails>> {
  return new Map((await read(supabase, {})).map((details) => [details.agencyId, details]));
}

/** Admin: one agency's details, newest first (the first is in use, the rest are earlier ones). */
export async function payoutDetailsHistory(
  supabase: Client,
  agencyId: string,
): Promise<PayoutDetails[]> {
  return read(supabase, { p_agency_id: agencyId, p_history: true });
}
