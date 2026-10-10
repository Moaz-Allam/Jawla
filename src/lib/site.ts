import { type AppLocale, routing } from "@/i18n/routing";

type Env = Record<string, string | undefined>;

// Absolute URLs for metadata (spec 0003 AC-13): Vercel's production host when set (Vercel provides
// VERCEL_PROJECT_PRODUCTION_URL on every deployment), else the local server.
export function siteUrl(): URL {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return new URL(host ? `https://${host}` : "http://localhost:3000");
}

/** A path in the given language, matching routing's `as-needed` prefix (English unprefixed). */
export function localePath(locale: AppLocale, path: string): string {
  return locale === routing.defaultLocale ? path : `/${locale}${path}`;
}

/**
 * Production and preview deployments on Vercel. Local machines and CI are neither, so only there may
 * test keys, the fake payment provider, and local fallbacks run (spec 0004 AC-35).
 */
export function isDeployment(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview";
}

/**
 * The app's own origin for links and checks we control (spec 0004 value sourcing): production uses
 * its production host, a preview its branch URL, everything else the local server. Never the
 * request's Host header, which a caller can set.
 */
export function appOrigin(env: Env = process.env): string {
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (env.VERCEL_ENV === "preview" && env.VERCEL_BRANCH_URL) {
    return `https://${env.VERCEL_BRANCH_URL}`;
  }
  return "http://localhost:3000";
}
