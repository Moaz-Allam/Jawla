import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { supabasePublishableKey, supabaseUrl } from "./env";

// Refreshes the Supabase auth session on each request and writes updated cookies to the response.
// `response` lets a caller (e.g. the i18n proxy) supply its own response to carry the cookies.
export async function updateSession(
  request: NextRequest,
  response: NextResponse = NextResponse.next({ request }),
): Promise<NextResponse> {
  const supabaseResponse = response;

  const supabase = createServerClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  // Keep this call directly after creating the client: it validates the JWT and refreshes
  // expired sessions. Code in between can cause users to be randomly logged out.
  await supabase.auth.getClaims();

  return supabaseResponse;
}
