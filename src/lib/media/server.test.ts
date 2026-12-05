import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0014 security review: before a new upload, an agency's own unused files older than an hour
// are removed (the database lets it hold only 4 unused files). Files in use, recent files, and
// folders are kept; a failure never blocks the upload.

vi.mock("server-only", () => ({}));
const warn = vi.fn();
vi.mock("@/lib/observability/logger", () => ({ logger: { warn, error: vi.fn() } }));

const { removeStaleAgencyUploads, STALE_AGENCY_UPLOAD_MS } = await import("./server");

const AGENCY = "a0000000-0000-4000-8000-000000000001";
const NOW = Date.parse("2026-12-05T12:00:00Z");
const old = new Date(NOW - STALE_AGENCY_UPLOAD_MS - 1000).toISOString();
const recent = new Date(NOW - 60_000).toISOString();

function client(
  files: unknown[],
  used: { media?: string[]; logos?: string[] } = {},
  listError = false,
) {
  const remove = vi.fn(async (paths: string[]) => {
    void paths;
    return { error: null };
  });
  const list = vi.fn(async () =>
    listError ? { data: null, error: { name: "StorageError" } } : { data: files, error: null },
  );
  const from = vi.fn((table: string) => ({
    select: () => ({
      or: async () => ({
        data: (used.media ?? []).map((p) => ({ storage_path: p, poster_path: null })),
        error: null,
      }),
      in: async () => ({
        data: table === "agencies" ? (used.logos ?? []).map((p) => ({ logo_path: p })) : [],
        error: null,
      }),
    }),
  }));
  return { supabase: { from, storage: { from: () => ({ list, remove }) } }, list, remove };
}

beforeEach(() => warn.mockClear());

describe("removeStaleAgencyUploads", () => {
  it("removes only old files nothing uses, and keeps recent files and folders", async () => {
    const { supabase, list, remove } = client(
      [
        { id: "1", name: "old-unused.jpg", created_at: old },
        { id: "2", name: "old-used.jpg", created_at: old },
        { id: "3", name: "logo-x.png", created_at: old },
        { id: "4", name: "recent.jpg", created_at: recent },
        { id: null, name: "folder", created_at: null },
      ],
      { media: [`agencies/${AGENCY}/old-used.jpg`], logos: [`agencies/${AGENCY}/logo-x.png`] },
    );
    await removeStaleAgencyUploads(supabase as never, AGENCY, NOW);
    expect(list).toHaveBeenCalledWith(`agencies/${AGENCY}`, { limit: 100 });
    expect(remove).toHaveBeenCalledWith([`agencies/${AGENCY}/old-unused.jpg`]);
  });

  it("removes nothing when every file is recent", async () => {
    const { supabase, remove } = client([{ id: "1", name: "a.jpg", created_at: recent }]);
    await removeStaleAgencyUploads(supabase as never, AGENCY, NOW);
    expect(remove).not.toHaveBeenCalled();
  });

  it("logs a failure and never throws", async () => {
    const { supabase, remove } = client([], {}, true);
    await expect(removeStaleAgencyUploads(supabase as never, AGENCY, NOW)).resolves.toBeUndefined();
    expect(remove).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("media: stale upload cleanup failed", expect.any(Object));
  });
});
