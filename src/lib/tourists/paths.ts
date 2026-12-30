import type { AppLocale } from "@/i18n/routing";
import { safeNextPath } from "@/lib/fx/return-path";
import { localePath } from "@/lib/site";

// Spec 0016 AC-3 to AC-5: the sign in page's address and where it sends a tourist afterwards.

/** The page of a path: no query, fragment, `/ar` prefix, or trailing slash. */
function bare(path: string): string {
  const page = path
    .split(/[?#]/)[0]!
    .replace(/^\/ar(?=\/|$)/, "")
    .replace(/\/+$/, "");
  return page || "/";
}

/** The two sign in pages: the code form and the old link address (spec 0021). */
function isSignInPage(path: string): boolean {
  const page = bare(path);
  return page === "/sign-in" || page === "/bookings/sign-in";
}

// Keys that carry a credential: the emailed link's `token`, Supabase Auth's tokens and code. They
// never travel in `next` (spec 0016 security review). Search text (`q`) does, so sign in returns to
// a search; `next` itself is kept out of analytics.
const CREDENTIAL_PARAMS = ["token", "access_token", "refresh_token", "code"];

/**
 * The header's "Sign in" `next` for the page it is on (AC-1): its path and query without credential
 * keys, or null on a sign in page.
 */
export function headerSignInNext(pathname: string, search: URLSearchParams): string | null {
  if (isSignInPage(pathname)) return null;
  const kept = new URLSearchParams(search);
  for (const key of CREDENTIAL_PARAMS) kept.delete(key);
  const query = kept.toString();
  return `${pathname}${query ? `?${query}` : ""}`;
}

/** `/sign-in`, with `next` (a path with its locale prefix) when given. */
export function signInPath(locale: AppLocale, next?: string): string {
  const page = localePath(locale, "/sign-in");
  return next ? `${page}?next=${encodeURIComponent(next)}` : page;
}

/**
 * Where a tourist goes after signing in: `next` when it is a safe same-site path (one leading `/`)
 * other than a sign in page, otherwise My bookings.
 */
export function afterSignInPath(locale: AppLocale, rawNext: unknown): string {
  const fallback = localePath(locale, "/bookings");
  const next = safeNextPath(rawNext, fallback);
  return isSignInPage(next) ? fallback : next;
}

/** Pages for a signed in tourist (and booking pages): sign out from them goes home (AC-2). */
export function isAccountOnlyPath(path: string): boolean {
  const page = bare(path);
  return ["/bookings", "/account", "/custom-trips"].some(
    (root) => page === root || page.startsWith(`${root}/`),
  );
}
