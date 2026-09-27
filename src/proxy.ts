import type { NextRequest } from "next/server";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { refreshSession } from "@/lib/supabase/proxy";

const handleI18nRouting = createIntlMiddleware(routing);

// Public pages must keep working without auth config (tourists have no accounts); staff pages that
// need a session fail loudly when they create a Supabase client.
const supabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

export async function proxy(request: NextRequest) {
  // 1. Refresh the session first so the refreshed cookies are on the request...
  const refreshed = supabaseConfigured ? await refreshSession(request) : [];
  // 2. ...then route locales: next-intl copies the (now updated) request headers downstream.
  const response = handleI18nRouting(request);
  // 3. Send the refreshed cookies to the browser too.
  for (const { name, value, options } of refreshed) {
    response.cookies.set(name, value, options);
  }
  return response;
}

export const config = {
  // Skip API routes, Next/Vercel internals, the analytics/error tunnels (/monitoring = Sentry,
  // /ingest = PostHog) as whole path segments, and files with an extension.
  matcher: ["/((?!(?:api|_next|_vercel|monitoring|ingest)(?:/|$)|.*\\..*).*)"],
};
