import { describe, expect, it, vi } from "vitest";

// Spec 0027: the one time copy of the files the site uses from the old Supabase bucket to R2. It
// only adds: a file already in R2 is never fetched or written, a key the app would never write is
// skipped, and every PUT is the signed one (If-None-Match: *), so nothing in R2 is replaced.

vi.mock("server-only", () => ({}));
const signUpload = vi.fn((key: string, contentType: string, byteSize: number) => ({
  url: `https://r2.test/b/${key}?sig&size=${byteSize}`,
  headers: { "content-type": contentType, "if-none-match": "*" },
}));
vi.mock("@/lib/storage/r2", () => ({
  headR2Object: vi.fn(),
  isSafeKey: (key: string) => key.length > 0 && !key.startsWith("/") && !key.includes(".."),
  signUpload,
}));

const { copyLegacyMediaFiles, legacyMediaUrl } = await import("./legacy-copy");

const settings = {
  endpoint: new URL("https://r2.test"),
  region: "auto",
  bucket: "b",
  accessKeyId: "id",
  secretAccessKey: "secret",
};
const SUPABASE = "https://project.supabase.co/";

function response(status: number, body = "", type = "image/jpeg") {
  return new Response(status === 204 ? null : body, {
    status,
    headers: { "content-type": type },
  });
}

describe("legacyMediaUrl", () => {
  it("points at the old public bucket and encodes each segment", () => {
    expect(legacyMediaUrl(SUPABASE, "trips/a b/c.jpg")).toBe(
      "https://project.supabase.co/storage/v1/object/public/media/trips/a%20b/c.jpg",
    );
  });
});

describe("copyLegacyMediaFiles", () => {
  it("copies only what R2 lacks, with the signed PUT, and counts each outcome", async () => {
    const inR2 = new Set(["trips/t/here.jpg"]);
    const head = vi.fn(async (key: string) =>
      inR2.has(key)
        ? { size: 10, contentType: "image/jpeg", contentEncoding: null, contentDisposition: null }
        : null,
    );
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const href = String(url);
      if (init?.method === "PUT") return response(href.includes("raced") ? 412 : 200);
      if (href.endsWith("/gone.jpg")) return response(404);
      if (href.endsWith("/broken.jpg")) return response(500);
      if (href.endsWith("/page.jpg")) return response(200, "<html>", "text/html");
      return response(200, "jpeg-bytes");
    }) as unknown as typeof globalThis.fetch;

    const result = await copyLegacyMediaFiles(
      [
        "trips/t/here.jpg",
        "trips/t/new.jpg",
        "trips/t/new.jpg",
        "trips/t/raced.jpg",
        "trips/t/gone.jpg",
        "trips/t/broken.jpg",
        "trips/t/page.jpg",
        "../escape.jpg",
      ],
      SUPABASE,
      settings,
      { fetch, head },
    );

    expect(result).toEqual({ checked: 6, copied: 1, present: 2, missing: 1, failed: 2 });
    expect(head).not.toHaveBeenCalledWith("../escape.jpg", settings);
    // A file already in R2 is never fetched from the old bucket.
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/here.jpg"), expect.anything());
    expect(signUpload).toHaveBeenCalledWith("trips/t/new.jpg", "image/jpeg", 10, settings);
    const puts = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(puts.map(([url]) => String(url).split("?")[0])).toEqual(
      expect.arrayContaining([
        "https://r2.test/b/trips/t/new.jpg",
        "https://r2.test/b/trips/t/raced.jpg",
      ]),
    );
    for (const [, init] of puts) {
      expect(init?.headers).toMatchObject({ "if-none-match": "*" });
    }
    // Never a type the site does not store.
    expect(signUpload).not.toHaveBeenCalledWith(
      "trips/t/page.jpg",
      expect.anything(),
      expect.anything(),
      settings,
    );
  });

  it("counts a thrown request as failed and keeps going", async () => {
    const head = vi.fn(async () => {
      throw new Error("network");
    });
    const fetch = vi.fn() as unknown as typeof globalThis.fetch;
    await expect(
      copyLegacyMediaFiles(["a/b.jpg", "a/c.jpg"], SUPABASE, settings, { fetch, head }),
    ).resolves.toEqual({ checked: 2, copied: 0, present: 0, missing: 0, failed: 2 });
  });
});
