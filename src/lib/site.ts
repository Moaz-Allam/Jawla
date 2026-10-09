import { type AppLocale, routing } from "@/i18n/routing";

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
