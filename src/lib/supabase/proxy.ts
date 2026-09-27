import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { NextRequest } from "next/server";
import type { Database } from "./database.types";
import { supabasePublishableKey, supabaseUrl } from "./env";

export type CookieToSet = { name: string; value: string; options: CookieOptions };

/**
 * Validates the Supabase session and refreshes it if expired.
 *
 * Refreshed cookies are written onto `request.cookies` (so any response built from this request
 * afterwards forwards them to server components in the same request) and returned so the caller
 * can also set them on its response for the browser. Call this BEFORE building the response:
 * a response built earlier holds a stale copy of the request headers.
 */
export async function refreshSession(request: NextRequest): Promise<CookieToSet[]> {
  const refreshed: CookieToSet[] = [];

  const supabase = createServerClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          request.cookies.set(cookie.name, cookie.value);
          refreshed.push(cookie);
        }
      },
    },
  });

  // Keep this call directly after creating the client: it validates the JWT and refreshes
  // expired sessions. Code in between can cause users to be randomly logged out.
  await supabase.auth.getClaims();

  return refreshed;
}
