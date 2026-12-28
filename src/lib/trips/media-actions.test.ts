import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0003 AC-5, security review 02a #1: a refused media insert hands its uploads back for removal,
// and the database releases only files no media row uses (spec 0027, pgTAP 177), so a replayed or
// crafted call can never delete a live photo. Spec 0027: a prepared upload is reserved for its exact
// type and size (a video with its poster), and a file is confirmed in storage before it is recorded.

const TRIP = "c0000000-0000-4000-8000-000000000001";
const FILE = `trips/${TRIP}/e0000000-0000-4000-8000-000000000001.jpg`;

let insertError: { code: string; message: string } | null = null;
let mediaCount = 0;
let boxedCount = 0;
let role: "admin" | "agency" = "admin";
const removed = vi.fn<(paths: string[]) => void>();
const confirmed = vi.fn<(paths: string[]) => void>();
const reserved =
  vi.fn<(files: { path: string; contentType: string; byteSize: number }[]) => void>();
const staleRemoved = vi.fn();
vi.mock("@/lib/media/server", () => ({
  reserveUploads: async (
    _supabase: unknown,
    files: { path: string; contentType: string; byteSize: number }[],
  ) => {
    reserved(files);
    return {
      ok: true,
      data: files.map((file) => ({ path: file.path, url: "https://r2.test/signed", headers: {} })),
    };
  },
  confirmUploads: async (paths: string[]) => confirmed(paths),
  removeMediaFiles: async (_supabase: unknown, paths: string[]) => removed(paths),
  removeStaleUploads: async () => staleRemoved(),
}));

const supabase = {
  from: (table: string) => ({
    insert: () => ({
      select: () => ({
        single: async () =>
          insertError ? { data: null, error: insertError } : { data: { id: "m1" }, error: null },
      }),
    }),
    select: (_columns: string, options?: { head?: boolean }) => ({
      eq: () =>
        options?.head
          ? {
              eq: () => ({
                is: async () => ({ count: mediaCount, error: null }),
                not: async () => ({ count: boxedCount, error: null }),
              }),
            }
          : {
              maybeSingle: async () => ({
                data: table === "trips" ? { id: TRIP } : null,
                error: null,
              }),
            },
    }),
  }),
};

vi.mock("@/lib/auth/session", () => ({
  requireListingEditor: async () => ({
    ok: true,
    staff: { userId: "a1", role },
    supabase,
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { error: vi.fn() } }));

const { addTripMedia, prepareMediaUpload } = await import("./media-actions");
const { MEDIA_LIMITS } = await import("./schemas");

const photo = { tripId: TRIP, kind: "photo", path: FILE, width: 1600, height: 1200 };

beforeEach(() => {
  insertError = null;
  mediaCount = 0;
  boxedCount = 0;
  role = "admin";
  removed.mockClear();
  confirmed.mockClear();
  reserved.mockClear();
  staleRemoved.mockClear();
});

describe("prepareMediaUpload", () => {
  it("reserves a video and its poster for their exact types and sizes", async () => {
    const prepared = await prepareMediaUpload({
      target: "trip",
      id: TRIP,
      kind: "video",
      contentType: "video/mp4",
      byteSize: 2000,
      posterBytes: 300,
    });
    if (!prepared.ok) throw new Error("expected an upload");
    const path = prepared.data.file.path;
    expect(path).toMatch(new RegExp(`^trips/${TRIP}/[0-9a-f-]{36}\\.mp4$`));
    expect(prepared.data.poster?.path).toBe(path.replace(/\.mp4$/, "-poster.jpg"));
    expect(reserved).toHaveBeenCalledWith([
      { path, contentType: "video/mp4", byteSize: 2000 },
      { path: path.replace(/\.mp4$/, "-poster.jpg"), contentType: "image/jpeg", byteSize: 300 },
    ]);
    // Spec 0027 security review: an admin sweeps too (every folder, only rows past the hold).
    expect(staleRemoved).toHaveBeenCalledOnce();
  });

  it("checks the limit before reserving, and clears an agency's stale uploads first", async () => {
    role = "agency";
    const input = {
      target: "trip",
      id: TRIP,
      kind: "photo",
      contentType: "image/jpeg",
      byteSize: 1000,
    };
    mediaCount = 100;
    expect(await prepareMediaUpload(input)).toEqual({ ok: false, code: "media_limit" });
    expect(reserved).not.toHaveBeenCalled();
    mediaCount = 0;
    const prepared = await prepareMediaUpload(input);
    expect(prepared.ok && prepared.data.poster).toBeNull();
    expect(staleRemoved).toHaveBeenCalledOnce();
  });

  it("counts the form's box photos apart, with room for a waiting one beside each live one", async () => {
    const input = {
      target: "trip",
      id: TRIP,
      kind: "photo",
      contentType: "image/jpeg",
      byteSize: 1000,
      boxed: true,
    };
    // A trip full of photos from before the form still takes the form's own.
    mediaCount = 100;
    boxedCount = MEDIA_LIMITS.photo * 2 - 1;
    expect((await prepareMediaUpload(input)).ok).toBe(true);
    boxedCount = MEDIA_LIMITS.photo * 2;
    expect(await prepareMediaUpload(input)).toEqual({ ok: false, code: "media_limit" });
  });
});

describe("addTripMedia cleanup", () => {
  it("hands the upload back when the database refuses it (wrong type, size, or missing)", async () => {
    insertError = { code: "P0001", message: "upload_missing" };
    await expect(addTripMedia(photo)).resolves.toEqual({ ok: false, code: "upload_missing" });
    expect(confirmed).toHaveBeenCalledWith([FILE]);
    expect(removed).toHaveBeenCalledWith([FILE]);
  });

  it("confirms the file and keeps it when the insert succeeds", async () => {
    await expect(addTripMedia(photo)).resolves.toEqual({ ok: true, data: { id: "m1" } });
    expect(confirmed).toHaveBeenCalledWith([FILE]);
    expect(removed).not.toHaveBeenCalled();
  });
});
