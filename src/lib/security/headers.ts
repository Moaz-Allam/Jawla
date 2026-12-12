// Response security headers for every page (security review 02a #6, G1 review 2026-10-11). Built here,
// used by next.config.ts, so the policy is unit tested.
//
// The Content Security Policy allows only what the app loads: its own origin (pages, Next's inline
// bootstrap scripts, the /ingest PostHog proxy, the /monitoring Sentry tunnel, Vercel's /_vercel
// scripts), Supabase (sign in and data), the media address (spec 0021: trip photos, videos, and
// logos on Cloudflare R2's public address), R2's upload endpoint (signed uploads), Cloudflare Turnstile
// (script and iframe), and Vercel's preview toolbar. Next's inline scripts need 'unsafe-inline'
// without nonces; development also needs 'unsafe-eval' for fast refresh, and Vercel Analytics and Speed
// Insights load their debug scripts from va.vercel-scripts.com there (deployments use /_vercel, our origin).

type Options = {
  supabaseUrl?: string;
  /** Where media files are served (`mediaBase`). */
  mediaBaseUrl?: string;
  /** The origin signed uploads are sent to (`r2UploadOrigin`). */
  uploadOrigin?: string | null;
  dev: boolean;
};

const TURNSTILE = "https://challenges.cloudflare.com";
const VERCEL_TOOLBAR = "https://vercel.live";
const VERCEL_DEV_SCRIPTS = "https://va.vercel-scripts.com";

/** The sources once each (locally the media address and Supabase share an origin). */
function unique(...sources: (string | null)[]): (string | null)[] {
  return sources.filter((source, index) => source === null || sources.indexOf(source) === index);
}

function origin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function contentSecurityPolicy({
  supabaseUrl,
  mediaBaseUrl,
  uploadOrigin,
  dev,
}: Options): string {
  const supabase = origin(supabaseUrl);
  const media = origin(mediaBaseUrl);
  const uploads = origin(uploadOrigin ?? undefined);
  const list = (...sources: (string | null | false)[]) => sources.filter(Boolean).join(" ");
  return [
    `default-src 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
    `frame-ancestors 'none'`,
    `form-action 'self'`,
    `script-src ${list("'self'", "'unsafe-inline'", dev && "'unsafe-eval'", TURNSTILE, VERCEL_TOOLBAR, dev && VERCEL_DEV_SCRIPTS)}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src ${list("'self'", "data:", "blob:", ...unique(supabase, media))}`,
    `media-src ${list("'self'", "blob:", ...unique(supabase, media))}`,
    `font-src 'self' data:`,
    `connect-src ${list("'self'", ...unique(supabase, uploads), TURNSTILE, VERCEL_TOOLBAR)}`,
    `frame-src ${list(TURNSTILE, VERCEL_TOOLBAR)}`,
    `worker-src 'self' blob:`,
  ].join("; ");
}

export function securityHeaders(options: Options): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    },
    { key: "Strict-Transport-Security", value: "max-age=31536000" },
  ];
}
