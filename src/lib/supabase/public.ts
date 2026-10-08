import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { supabasePublishableKey, supabaseUrl } from "./env";

// Public pages read through this client (spec 0003 AC-10): the publishable key and never a session,
// so the database sees `anon` and RLS plus column grants are the only gate. A signed in staff member
// sees exactly what an anonymous visitor sees. Public loaders always name their columns: `select *`
// fails for anon by design.
export function createPublicClient() {
  return createClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
