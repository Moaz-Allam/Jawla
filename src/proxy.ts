import { type NextRequest, NextResponse } from "next/server";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { refreshSession } from "@/lib/supabase/proxy";

const handleI18nRouting = createIntlMiddleware(routing);
// The admin area is English only (spec 0002 AC-14): never redirect it to /ar by cookie or browser
// language, which would bounce against the /ar/admin → English redirect below. The two step page is
// English for admins and in the agency's language for agencies (spec 0023 AC-7): it is never sent to
// /ar by detection, and its page sends an admin on /ar/account/two-step to English. The recovery
// codes page works the same way.
const handleAdminRouting = createIntlMiddleware({ ...routing, localeDetection: false });

const ADMIN_PATH = /^\/(?:admin|account\/(?:two-step|recovery-codes))(\/|$)/;
const ARABIC_ADMIN_PATH = /^\/ar\/admin(\/|$)/;

// Public pages must keep working without auth config (tourists have no accounts); staff pages that
// need a session fail loudly when they create a Supabase client.
const supabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

// Supabase Auth keeps its session in `sb-<project>-auth-token` cookies (chunked as `.0`, `.1`, ...).
// Without one there is no session to refresh, so most visitors and every bot skip the Supabase
// client entirely (owner 2026-12-17: this proxy runs on every page request, cached pages included).
function hasAuthCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"));
}

export async function proxy(request: NextRequest) {
  // 1. Refresh the session first so the refreshed cookies are on the request...
  const refreshed =
    supabaseConfigured && hasAuthCookie(request) ? await refreshSession(request) : [];

  // 2. ...then route locales: next-intl copies the (now updated) request headers downstream.
  const { pathname } = request.nextUrl;
  let response: NextResponse;
  if (ARABIC_ADMIN_PATH.test(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.slice("/ar".length);
    response = NextResponse.redirect(url);
  } else if (ADMIN_PATH.test(pathname)) {
    response = handleAdminRouting(request);
  } else {
    response = handleI18nRouting(request);
  }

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
