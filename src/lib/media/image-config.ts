import type { NextConfig } from "next";

// Next.js image resizing settings (spec 0003 AC-17). Only public files of the `media` bucket on the
// configured Supabase host may be resized. Kept free of `@/` imports: next.config.ts loads it.

type ImagesConfig = NonNullable<NextConfig["images"]>;

export const MEDIA_PUBLIC_PATH = "/storage/v1/object/public/media/";

/** Resized copies live 31 days: storage paths are never reused, so a cached copy never goes stale. */
const CACHE_TTL_SECONDS = 31 * 24 * 60 * 60;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "host.docker.internal"]);

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost");
}

/**
 * The `images` block for next.config.ts. Without a Supabase URL (CI's build job) there is no remote
 * pattern and a warning, never a throw. Local Supabase needs `dangerouslyAllowLocalIP`, which is off
 * for every other host.
 */
export function mediaImagesConfig(
  supabaseUrl: string | undefined,
  warn: (message: string) => void = console.warn,
): ImagesConfig {
  const base: ImagesConfig = { minimumCacheTTL: CACHE_TTL_SECONDS };
  if (!supabaseUrl) {
    warn("NEXT_PUBLIC_SUPABASE_URL is not set: trip images cannot be resized by this build.");
    return { ...base, remotePatterns: [] };
  }

  let url: URL;
  try {
    url = new URL(supabaseUrl);
  } catch {
    warn(
      "NEXT_PUBLIC_SUPABASE_URL is not a valid URL: trip images cannot be resized by this build.",
    );
    return { ...base, remotePatterns: [] };
  }

  const protocol = url.protocol === "http:" ? "http" : "https";
  return {
    ...base,
    remotePatterns: [
      {
        protocol,
        hostname: url.hostname,
        port: url.port,
        pathname: `${MEDIA_PUBLIC_PATH}**`,
        search: "",
      },
    ],
    ...(isLocalHost(url.hostname) ? { dangerouslyAllowLocalIP: true } : {}),
  };
}
