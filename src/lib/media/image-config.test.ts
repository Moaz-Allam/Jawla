import { describe, expect, it, vi } from "vitest";
import { isLocalHost, mediaImagesConfig } from "./image-config";

// Spec 0003 AC-17: resizing accepts only the media bucket's public files on the Supabase host; local
// Supabase works in development and end to end runs; a build without Supabase settings succeeds.

describe("mediaImagesConfig", () => {
  it("allows only the media bucket's public path on the cloud host", () => {
    const config = mediaImagesConfig("https://abc.supabase.co", vi.fn());
    expect(config.remotePatterns).toEqual([
      {
        protocol: "https",
        hostname: "abc.supabase.co",
        port: "",
        pathname: "/storage/v1/object/public/media/**",
        search: "",
      },
    ]);
    expect(config.dangerouslyAllowLocalIP).toBeUndefined();
    expect(config.minimumCacheTTL).toBe(31 * 24 * 60 * 60);
  });

  it("allows local IPs only for a local Supabase", () => {
    const config = mediaImagesConfig("http://127.0.0.1:55321", vi.fn());
    expect(config.remotePatterns).toEqual([
      expect.objectContaining({ protocol: "http", hostname: "127.0.0.1", port: "55321" }),
    ]);
    expect(config.dangerouslyAllowLocalIP).toBe(true);
  });

  it("warns instead of throwing when the Supabase URL is missing or invalid", () => {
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
