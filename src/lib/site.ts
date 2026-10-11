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
 * Production and preview deployments on Vercel, and any other production build that does not say it
 * runs locally (`LEAL_LOCAL_RUN=1`, set by the end to end wrapper and the CI build). Only off
 * deployments may test keys, the fake payment provider, the outbox, and local fallbacks run (spec
 * 0004 AC-35); an unknown host fails closed instead (G1 review 2026-10-11). Server side only: the
 * browser bundle never decides this.
 */
export function isDeployment(env: Env = process.env): boolean {
  if (env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview") return true;
  return env.NODE_ENV === "production" && env.LEAL_LOCAL_RUN !== "1";
}

/**
 * The app's own origin for links and checks we control (spec 0004 value sourcing): production uses
 * its production host, a preview its branch URL, everything else the local server. Never the
 * request's Host header, which a caller can set. Off deployments `LOCAL_APP_ORIGIN` may name another
 * local origin (end to end tests serve on 127.0.0.1:3100, and cookies are per host).
 */
export function appOrigin(env: Env = process.env): string {
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (env.VERCEL_ENV === "preview" && env.VERCEL_BRANCH_URL) {
    return `https://${env.VERCEL_BRANCH_URL}`;
  }
  // A deployment without its host would hand XPay a localhost return URL: fail loudly instead.
  if (isDeployment(env)) {
    const missing =
      env.VERCEL_ENV === "production"
        ? "VERCEL_PROJECT_PRODUCTION_URL"
        : env.VERCEL_ENV === "preview"
          ? "VERCEL_BRANCH_URL"
          : "VERCEL_ENV (or LEAL_LOCAL_RUN=1 for a local production build)";
    throw new Error(`Missing ${missing} on a deployment.`);
  }
  if (env.LOCAL_APP_ORIGIN) {
    const local = new URL(env.LOCAL_APP_ORIGIN);
    if (["localhost", "127.0.0.1"].includes(local.hostname)) return local.origin;
  }
  return "http://localhost:3000";
}
