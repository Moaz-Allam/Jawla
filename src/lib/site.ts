import { type AppLocale, routing } from "@/i18n/routing";

type Env = Record<string, string | undefined>;

// Two hosts run the same build (owner 2026-12-21): Vercel, which sets VERCEL_ENV and
// VERCEL_PROJECT_PRODUCTION_URL itself, and a plain Node host (Hostinger), where the owner sets
// DEPLOY_ENV=production and SITE_HOST=leal.world. Vercel's own values win where both are set.

const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** "production" or "preview" on a deployment, else undefined. Off Vercel only "production" exists. */
export function deployEnv(env: Env = process.env): "production" | "preview" | undefined {
  if (env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview") return env.VERCEL_ENV;
  if (env.VERCEL_ENV) return undefined;
  return env.DEPLOY_ENV?.trim() === "production" ? "production" : undefined;
}

/** The production host name (`leal.world`): Vercel's, else SITE_HOST; a bare host name only. */
export function productionHost(env: Env = process.env): string | undefined {
  const host = (env.VERCEL_PROJECT_PRODUCTION_URL || env.SITE_HOST)?.trim().toLowerCase();
  return host && HOST_PATTERN.test(host) ? host : undefined;
}

/** Which kind of host serves this build, for logs and error reports. */
export function hostingName(env: Env = process.env): "vercel" | "node" {
  return env.VERCEL ? "vercel" : "node";
}

// Absolute URLs for metadata (spec 0003 AC-13): the production host when set, else the local server.
export function siteUrl(): URL {
  const host = productionHost();
  if (host) return new URL(`https://${host}`);
  // A host that is set but not a bare host name is a setup mistake: fail like an invalid URL would.
  const raw = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.SITE_HOST;
  if (raw?.trim()) throw new TypeError("The production host is not a bare host name.");
  return new URL("http://localhost:3000");
}

/** A path in the given language, matching routing's `as-needed` prefix (English unprefixed). */
export function localePath(locale: AppLocale, path: string): string {
  return locale === routing.defaultLocale ? path : `/${locale}${path}`;
}

/**
 * Production and preview deployments (Vercel, or DEPLOY_ENV on another host), and any other production build that does not say it
 * runs locally (`LEAL_LOCAL_RUN=1`, set by the end to end wrapper and the CI build). Only off
 * deployments may test keys, the fake payment provider, the outbox, and local fallbacks run (spec
 * 0004 AC-35); an unknown host fails closed instead (G1 review 2026-10-11). Server side only: the
 * browser bundle never decides this.
 */
export function isDeployment(env: Env = process.env): boolean {
  if (deployEnv(env)) return true;
  return env.NODE_ENV === "production" && env.LEAL_LOCAL_RUN !== "1";
}

/**
 * The app's own origin for links and checks we control (spec 0004 value sourcing): production uses
 * its production host, a preview its branch URL, everything else the local server. Never the
 * request's Host header, which a caller can set. Off deployments `LOCAL_APP_ORIGIN` may name another
 * local origin (end to end tests serve on 127.0.0.1:3100, and cookies are per host).
 */
export function appOrigin(env: Env = process.env): string {
  const stage = deployEnv(env);
  const host = productionHost(env);
  if (stage === "production" && host) return `https://${host}`;
  if (stage === "preview" && env.VERCEL_BRANCH_URL) {
    return `https://${env.VERCEL_BRANCH_URL}`;
  }
  // A deployment without its host would hand XPay a localhost return URL: fail loudly instead.
  if (isDeployment(env)) {
    const missing =
      stage === "production"
        ? env.VERCEL_ENV
          ? "VERCEL_PROJECT_PRODUCTION_URL"
          : "SITE_HOST (a bare host name such as leal.world)"
        : stage === "preview"
          ? "VERCEL_BRANCH_URL"
          : "DEPLOY_ENV=production and SITE_HOST off Vercel (or LEAL_LOCAL_RUN=1 for a local production build)";
    throw new Error(`Missing ${missing} on a deployment.`);
  }
  if (env.LOCAL_APP_ORIGIN) {
    const local = new URL(env.LOCAL_APP_ORIGIN);
    if (["localhost", "127.0.0.1"].includes(local.hostname)) return local.origin;
  }
  return "http://localhost:3000";
}
