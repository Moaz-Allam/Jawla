import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { type Answers, typedKey } from "./answers";

// Spec 0034: activities an agency typed itself. Each one waits for a Leal admin, once per trip and
// wording (`public.trip_typed_activities`); a page shows it only once approved, and the database
// refuses live answers with words nobody approved (`private.guard_trip_typed`).

type Client = SupabaseClient<Database>;
export type TypedReview = "pending" | "approved" | "declined";
export type TypedReviews = Record<string, TypedReview>;

/** Every typed activity of the answers, once by its key. */
export function typedTexts(answers: Answers): string[] {
  const seen = new Map<string, string>();
  for (const stop of answers.stops ?? []) {
    for (const item of stop.typed ?? []) seen.set(typedKey(item.text), item.text);
  }
  return [...seen.values()];
}

/** Whether Leal approved every typed activity of the answers. */
export function typedApproved(answers: Answers, reviews: TypedReviews): boolean {
  return typedTexts(answers).every((text) => reviews[typedKey(text)] === "approved");
}

/** What Leal said of a trip's typed activities, by key. Read with the caller's session or the secret key. */
export async function loadTypedReviews(supabase: Client, tripId: string): Promise<TypedReviews> {
  const { data, error } = await supabase
    .from("trip_typed_activities")
    .select("text_key, status")
    .eq("trip_id", tripId);
  if (error) throw new Error(`loadTypedReviews failed (${error.code ?? "unknown"}).`);
  return Object.fromEntries(data.map((row) => [row.text_key, row.status as TypedReview]));
}

/** Asks Leal to check the typed activities not asked about yet; an answer already given stays. */
export async function requestTypedReviews(
  supabase: Client,
  tripId: string,
  answers: Answers,
  reviews: TypedReviews,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const missing = typedTexts(answers).filter((text) => reviews[typedKey(text)] === undefined);
  if (missing.length === 0) return { ok: true };
  for (const text of missing) {
    // The database fills in the agency from the trip (a login may write only these two columns).
    const { error } = await supabase
      .from("trip_typed_activities")
      .insert({ trip_id: tripId, text } as never);
    // 23505: another window asked first; the request is there either way.
    if (!error || error.code === "23505") continue;
    if (error.code === "P0001" && error.message) return { ok: false, code: error.message };
    // Not this login's trip (RLS): refused, never a crash.
    if (error.code === "42501") return { ok: false, code: "forbidden" };
    throw new Error(`requestTypedReviews failed (${error.code ?? "unknown"}).`);
  }
  return { ok: true };
}
