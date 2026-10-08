import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./env";

export type PasswordCheck = "correct" | "wrong" | "rate_limited";

/**
 * Checks a staff member's current password (spec 0002, changeOwnPassword) with a throwaway sign in
 * on a client that never stores a session, then revokes that extra session right away.
 */
export async function verifyPassword(email: string, password: string): Promise<PasswordCheck> {
  const client = createClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "over_request_rate_limit" || error.status === 429) return "rate_limited";
    if (error.code === "invalid_credentials") return "wrong";
    throw new Error(`Password check failed (${error.code ?? error.status ?? "unknown"}).`);
  }
  await client.auth.signOut({ scope: "local" });
  return "correct";
}
