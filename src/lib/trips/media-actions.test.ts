import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0003 AC-5, security review 02a #1: a refused media insert removes only uploaded files that
// no media row uses, so a replayed or crafted call can never delete a live photo.

const TRIP = "c0000000-0000-4000-8000-000000000001";
const FILE = `trips/${TRIP}/e0000000-0000-4000-8000-000000000001.jpg`;

let insertError: { code: string; message: string } | null = null;
let referenced: { storage_path: string; poster_path: string | null }[] = [];
const removed = vi.fn(async () => ({ error: null }));

const supabase = {
  from: () => ({
    insert: () => ({
      select: () => ({
        single: async () =>
          insertError ? { data: null, error: insertError } : { data: { id: "m1" }, error: null },
      }),
    }),
    select: () => ({ or: async () => ({ data: referenced, error: null }) }),
  }),
  storage: { from: () => ({ remove: removed }) },
};

vi.mock("@/lib/auth/session", () => ({
  requireListingEditor: async () => ({
    ok: true,
    staff: { userId: "a1", role: "admin" },
    supabase,
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { error: vi.fn() } }));

const { addTripMedia } = await import("./media-actions");

const photo = { tripId: TRIP, kind: "photo", path: FILE, width: 1600, height: 1200 };

beforeEach(() => {
  insertError = null;
  referenced = [];
  removed.mockClear();
});

describe("addTripMedia cleanup", () => {
  it("removes the uploaded file when the database refuses it (wrong type, size, or missing)", async () => {
    insertError = { code: "P0001", message: "upload_missing" };
    await expect(addTripMedia(photo)).resolves.toEqual({ ok: false, code: "upload_missing" });
    expect(removed).toHaveBeenCalledWith([FILE]);
  });

  it("never removes a file another media row already uses", async () => {
    insertError = {
      code: "23505",
      message: 'duplicate key value violates unique constraint "trip_media_storage_path_key"',
    };
    referenced = [{ storage_path: FILE, poster_path: null }];
    await expect(addTripMedia(photo)).resolves.toEqual({ ok: false, code: "already_added" });
    expect(removed).not.toHaveBeenCalled();
  });

  it("keeps the file when the insert succeeds", async () => {
    await expect(addTripMedia(photo)).resolves.toEqual({ ok: true, data: { id: "m1" } });
    expect(removed).not.toHaveBeenCalled();
  });
});
