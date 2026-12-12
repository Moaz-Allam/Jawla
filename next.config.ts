import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { withSentryConfig } from "@sentry/nextjs/config";
import { mediaBase, mediaImagesConfig } from "./src/lib/media/image-config";
import { securityHeaders } from "./src/lib/security/headers";
import { r2UploadOrigin } from "./src/lib/storage/r2-location";

const withNextIntl = createNextIntlPlugin();

// Spec 0021: media files are served from Cloudflare R2's public address. A production build without
// it would point every photo at the old Supabase bucket, so it fails instead. (A preview without it
// still reads the old bucket, which keeps its copies for a week after the move.)
if (process.env.VERCEL_ENV === "production" && !process.env.NEXT_PUBLIC_MEDIA_BASE_URL) {
  throw new Error("NEXT_PUBLIC_MEDIA_BASE_URL is not set. See .env.example (spec 0021).");
}
// The upload address goes into connect-src, which is fixed at build: without the account id every
// upload would be blocked by the browser while the server kept signing them (slice review).
if (process.env.VERCEL_ENV === "production" && !r2UploadOrigin(process.env)) {
  throw new Error("R2_ACCOUNT_ID is missing or invalid. See .env.example (spec 0021).");
}
const mediaBaseUrl = mediaBase(
  process.env.NEXT_PUBLIC_MEDIA_BASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_URL,
);

const nextConfig: NextConfig = {
  // Trip photos: resized from the media address only (spec 0003 AC-17, spec 0021).
  images: mediaImagesConfig(mediaBaseUrl),
  // A full Content Security Policy and hardening headers on every response (security review 02a
  // #6, G1 review 2026-10-11; see src/lib/security/headers.ts).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
          mediaBaseUrl,
          uploadOrigin: r2UploadOrigin(process.env),
          dev: process.env.NODE_ENV !== "production",
        }),
      },
      // Booking links carry a view token: no other site ever learns it (spec 0004 AC-28).
      ...["/bookings/:path*", "/ar/bookings/:path*"].map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
    ];
  },
  // PostHog first-party proxy (US cloud): /ingest → PostHog, so ad blockers don't drop events.
  async rewrites() {
    // Spec 0010 AC-4: e2e builds send every `/ingest` request to the local sink, never to PostHog.
    const sink = process.env.LEAL_E2E_INGEST;
    if (sink) return [{ source: "/ingest/:path*", destination: `${sink}/:path*` }];
    return [
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      { source: "/ingest/:path*", destination: "https://us.i.posthog.com/:path*" },
    ];
  },
  // Required by the PostHog proxy (its API paths use trailing slashes).
  skipTrailingSlashRedirect: true,
};

export default withSentryConfig(withNextIntl(nextConfig), {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: "jawla-i1",
  project: "jawla",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // Note: must not be matched by proxy.ts, otherwise client-side error reporting fails.
  tunnelRoute: "/monitoring",

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors.
    automaticVercelMonitors: true,

    treeshake: {
      // Automatically tree-shake Sentry logger statements to reduce bundle size
      removeDebugLogging: true,
    },
  },
});
