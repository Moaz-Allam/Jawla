import { afterEach, describe, expect, it, vi } from "vitest";
import { mediaUrl } from "./media-url";

// Spec 0021 (slice review): media files are read from R2's public address, or locally from the
// Supabase stand-in's public media path; each path segment is encoded, the slashes kept.

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("mediaUrl", () => {
  it("joins R2's public address and the encoded path", () => {
    vi.stubEnv("NEXT_PUBLIC_MEDIA_BASE_URL", "https://pub-abc.r2.dev/");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    expect(mediaUrl("trips/t 1/a#b.jpg")).toBe("https://pub-abc.r2.dev/trips/t%201/a%23b.jpg");
  });

  it("falls back to the Supabase media path when no media address is set (local runs)", () => {
    vi.stubEnv("NEXT_PUBLIC_MEDIA_BASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
    expect(mediaUrl("site/hero-x.jpg")).toBe(
      "http://127.0.0.1:55321/storage/v1/object/public/media/site/hero-x.jpg",
    );
  });

  it("throws when neither address is set", () => {
    vi.stubEnv("NEXT_PUBLIC_MEDIA_BASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(() => mediaUrl("trips/t/p.jpg")).toThrow(/NEXT_PUBLIC_MEDIA_BASE_URL/);
  });
});
