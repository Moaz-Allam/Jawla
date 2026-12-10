import "server-only";
import { dbError } from "@/lib/db/errors";
import type { TouristDetails } from "@/lib/bookings/schemas";
import { createClient } from "@/lib/supabase/server";
import { getTouristSession } from "./queries";

// Saved checkout details (spec 0019 AC-9 to AC-11). Always the tourist's OWN session: the two
// `api` functions read and write only the caller's row, and only for a tourist the database counts
// (`private.tourist_email()`), so no secret key is involved (rule 3).

export type SavedDetails = { fullName: string; phone: string; nationality: string };

/** The signed in tourist at checkout: the proved account email and any saved details. */
export type CheckoutAccount = { email: string; details: SavedDetails | null };

/** Spec 0020: the client that has just signed the tourist in (its session is not in the cookies). */
type ServerClient = Awaited<ReturnType<typeof createClient>>;

/** AC-10: null for a guest, staff, or a tourist the database no longer counts. */
export async function loadCheckoutAccount(): Promise<CheckoutAccount | null> {
  const session = await getTouristSession();
  if (session.status !== "tourist" || !session.email) return null;
  return { email: session.email, details: await loadMyDetails() };
}

/** AC-9: the caller's saved details, or null when none are saved. */
export async function loadMyDetails(client?: ServerClient): Promise<SavedDetails | null> {
  const supabase = client ?? (await createClient());
  const { data, error } = await supabase.schema("api").rpc("my_details");
  if (error) throw new Error(`Reading saved details failed (${error.code ?? "unknown"}).`);
  const row = data?.[0];
  return row ? { fullName: row.full_name, phone: row.phone, nationality: row.nationality } : null;
}

/**
 * AC-9: saves the caller's details; a refusal comes back as its code (`invalid_phone`, ...). Spec
 * 0020 passes the client that has just signed the tourist in, whose session the request cookies do
 * not carry yet.
 */
export async function saveMyDetails(
  details: TouristDetails,
  client?: ServerClient,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const supabase = client ?? (await createClient());
  const { error } = await supabase.schema("api").rpc("save_my_details", {
    p_full_name: details.fullName,
    p_phone: details.phone,
    p_nationality: details.nationality,
  });
  if (!error) return { ok: true };
  const known = dbError(error);
  if (known) return { ok: false, code: known.code };
  throw new Error(`Saving details failed (${error.code ?? "unknown"}).`);
}
