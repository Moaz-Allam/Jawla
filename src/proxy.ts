import type { NextRequest } from "next/server";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { updateSession } from "@/lib/supabase/proxy";

const handleI18nRouting = createIntlMiddleware(routing);

// Public pages must keep working without auth config (tourists have no accounts); staff pages that
// need a session fail loudly when they create a Supabase client.
const supabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

export async function proxy(request: NextRequest) {
  // Locale routing decides the response (rewrite/redirect); Supabase refreshes auth cookies on it.
  const response = handleI18nRouting(request);
  return supabaseConfigured ? updateSession(request, response) : response;
}

export const config = {
  // Skip API routes, Next internals, Vercel internals, the analytics/error tunnels
  // (/monitoring = Sentry, /ingest = PostHog), and files with an extension.
  matcher: ["/((?!api|_next|_vercel|monitoring|ingest|.*\\..*).*)"],
};
