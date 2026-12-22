import type { NextConfig } from "next";

// Where media files are served, and Next.js image resizing settings (spec 0003 AC-17; spec 0027:
// the files live in Cloudflare R2). Only files under the media address may be resized. Kept free of
// `@/` imports: next.config.ts loads it.

type ImagesConfig = NonNullable<NextConfig["images"]>;

/** The public path of local Supabase's `media` bucket: the local and CI stand-in for R2. */
export const MEDIA_PUBLIC_PATH = "/storage/v1/object/public/media/";

/**
 * The public address media files are served from, without a trailing slash:
 * `NEXT_PUBLIC_MEDIA_BASE_URL` (R2's public address in deployments), else the local stand-in, the
 * Supabase `media` bucket. Undefined when neither is set (CI's build job).
 */
export function mediaBase(
  mediaBaseUrl: string | undefined,
  supabaseUrl: string | undefined,
): string | undefined {
  const explicit = mediaBaseUrl?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  if (supabaseUrl) return `${supabaseUrl.replace(/\/+$/, "")}${MEDIA_PUBLIC_PATH.slice(0, -1)}`;
  return undefined;
}

/** Resized copies live 31 days: storage paths are never reused, so a cached copy never goes stale. */
const CACHE_TTL_SECONDS = 31 * 24 * 60 * 60;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "host.docker.internal"]);

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost");
}

/**
 * The `images` block for next.config.ts, for the media address from `mediaBase`. Without one (CI's
 * build job) there is no remote pattern and a warning, never a throw. A local address needs
 * `dangerouslyAllowLocalIP`, which is off for every other host.
 */
export function mediaImagesConfig(
  base: string | undefined,
  warn: (message: string) => void = console.warn,
): ImagesConfig {
  const config: ImagesConfig = { minimumCacheTTL: CACHE_TTL_SECONDS };
  if (!base) {
    warn("No media address is set: trip images cannot be resized by this build.");
    return { ...config, remotePatterns: [] };
  }

  let url: URL;
  try {
    url = new URL(base);
  } catch {
    warn("The media address is not a valid URL: trip images cannot be resized by this build.");
    return { ...config, remotePatterns: [] };
  }

  const protocol = url.protocol === "http:" ? "http" : "https";
  return {
    ...config,
    remotePatterns: [
      {
        protocol,
        hostname: url.hostname,
        port: url.port,
        pathname: `${url.pathname.replace(/\/+$/, "")}/**`,
        search: "",
      },
    ],
    ...(isLocalHost(url.hostname) ? { dangerouslyAllowLocalIP: true } : {}),
  };
}
