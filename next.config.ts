import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { withSentryConfig } from "@sentry/nextjs/config";
import { mediaImagesConfig } from "./src/lib/media/image-config";

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  // Trip photos: resized from the public `media` bucket only (spec 0003 AC-17).
  images: mediaImagesConfig(process.env.NEXT_PUBLIC_SUPABASE_URL),
  // No site may frame our pages: admin publish and delete buttons can't be clickjacked
  // (security review 02a #6). A full CSP comes before gate G1.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
  // PostHog first-party proxy (US cloud): /ingest → PostHog, so ad blockers don't drop events.
  async rewrites() {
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
