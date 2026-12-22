import { describe, expect, it, vi } from "vitest";
import { isLocalHost, mediaBase, mediaImagesConfig } from "./image-config";

// Spec 0003 AC-17: resizing accepts only files under the media address. Spec 0027: that is R2's
// public address in deployments, and local Supabase's media bucket (the stand-in) in development and
// end to end runs; a build without either succeeds.

const R2_PUBLIC = "https://pub-c0ef702e6d6e4d5ab6185508ecdc6856.r2.dev";

describe("mediaBase", () => {
  it("prefers the configured media address, without a trailing slash", () => {
    expect(mediaBase(`${R2_PUBLIC}/`, "https://abc.supabase.co")).toBe(R2_PUBLIC);
  });

  it("falls back to the local stand-in, the Supabase media bucket", () => {
    expect(mediaBase(undefined, "http://127.0.0.1:55321/")).toBe(
      "http://127.0.0.1:55321/storage/v1/object/public/media",
    );
    expect(mediaBase(" ", undefined)).toBeUndefined();
  });
});

describe("mediaImagesConfig", () => {
  it("allows only the media address", () => {
    const config = mediaImagesConfig(R2_PUBLIC, vi.fn());
    expect(config.remotePatterns).toEqual([
      {
        protocol: "https",
        hostname: "pub-c0ef702e6d6e4d5ab6185508ecdc6856.r2.dev",
        port: "",
        pathname: "/**",
        search: "",
      },
    ]);
    expect(config.dangerouslyAllowLocalIP).toBeUndefined();
    expect(config.minimumCacheTTL).toBe(31 * 24 * 60 * 60);
  });

  it("allows only the bucket's public path on a Supabase stand-in", () => {
    const config = mediaImagesConfig(mediaBase(undefined, "https://abc.supabase.co"), vi.fn());
    expect(config.remotePatterns).toEqual([
      expect.objectContaining({
        hostname: "abc.supabase.co",
        pathname: "/storage/v1/object/public/media/**",
      }),
    ]);
  });

  it("allows local IPs only for a local address", () => {
    const config = mediaImagesConfig(mediaBase(undefined, "http://127.0.0.1:55321"), vi.fn());
    expect(config.remotePatterns).toEqual([
      expect.objectContaining({ protocol: "http", hostname: "127.0.0.1", port: "55321" }),
    ]);
    expect(config.dangerouslyAllowLocalIP).toBe(true);
  });

  it("warns instead of throwing when the media address is missing or invalid", () => {
    const warn = vi.fn();
    expect(mediaImagesConfig(undefined, warn).remotePatterns).toEqual([]);
    expect(mediaImagesConfig("not a url", warn).remotePatterns).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("isLocalHost", () => {
  it.each(["localhost", "127.0.0.1", "[::1]", "app.localhost"])("%s is local", (host) => {
    expect(isLocalHost(host)).toBe(true);
  });
  it.each(["abc.supabase.co", "127.0.0.1.example.com"])("%s is not local", (host) => {
    expect(isLocalHost(host)).toBe(false);
  });
});
