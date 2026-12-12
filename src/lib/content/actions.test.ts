import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0005 AC-13: a refused save removes only the upload it just made, a replaced file is removed
// after the new path is saved, and a path the row already uses is never removed. Spec 0021: a new
// upload is confirmed in storage before it is saved, and removals go through the storage door (the
// database releases only files nothing uses, pgTAP 177).

const ID = "d0000000-0000-4000-8000-000000000001";
const OLD_DESTINATION = `destinations/${ID}/e0000000-0000-4000-8000-000000000001.jpg`;
const NEW_DESTINATION = `destinations/${ID}/e0000000-0000-4000-8000-000000000002.jpg`;
const OLD_HERO = "site/hero-e0000000-0000-4000-8000-000000000001.jpg";
const NEW_HERO = "site/hero-e0000000-0000-4000-8000-000000000002.jpg";

let current: Record<string, string | null> | null = null;
let updateError: { code: string; message: string } | null = null;
let updatedRows: { id: string }[] = [];
let insertError: { code: string; message: string } | null = null;
const written: { op: "insert" | "update"; row: Record<string, unknown> }[] = [];
const removed = vi.fn<(paths: string[]) => void>();
const confirmed = vi.fn<(paths: string[]) => void>();
const staleRemoved = vi.fn();
vi.mock("@/lib/media/server", () => ({
  reserveUploads: async (_supabase: unknown, files: { path: string }[]) => ({
    ok: true,
    data: files.map((file) => ({ path: file.path, url: "https://r2.test/signed", headers: {} })),
  }),
  confirmUploads: async (paths: string[]) => confirmed(paths),
  removeMediaFiles: async (_supabase: unknown, paths: string[]) => removed(paths),
  removeStaleUploads: async () => staleRemoved(),
}));

const supabase = {
  from: () => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: current, error: null }) }),
      maybeSingle: async () => ({ data: current, error: null }),
    }),
    update: (row: Record<string, unknown>) => {
      written.push({ op: "update", row });
      return {
        eq: () => ({
          select: async () => ({ data: updateError ? null : updatedRows, error: updateError }),
        }),
      };
    },
    insert: (row: Record<string, unknown>) => {
      written.push({ op: "insert", row });
      return {
        select: () => ({
          single: async () => ({ data: insertError ? null : { id: ID }, error: insertError }),
        }),
      };
    },
  }),
};

vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ ok: true, staff: { userId: "a1" }, supabase }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

const {
  createDestination,
  prepareContentImageUpload,
  renameDestination,
  setDestinationImage,
  setHeroImage,
} = await import("./actions");
const { isHeroImagePath } = await import("./schemas");

const refused = { code: "P0001", message: "upload_missing" };

beforeEach(() => {
  current = null;
  updateError = null;
  insertError = null;
  updatedRows = [{ id: ID }];
  written.length = 0;
  removed.mockClear();
  confirmed.mockClear();
  staleRemoved.mockClear();
});

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("destination Arabic names (spec 0018 AC-11)", () => {
  it("saves the Arabic name with a new destination, and none when it is left empty", async () => {
    await expect(
      createDestination(null, form({ name: "Siwa", nameAr: " سيوة ", slug: "siwa" })),
    ).resolves.toEqual({ ok: true, data: { id: ID } });
    await createDestination(null, form({ name: "Dahab", slug: "dahab" }));
    expect(written).toEqual([
      { op: "insert", row: { name: "Siwa", name_ar: "سيوة", slug: "siwa" } },
      { op: "insert", row: { name: "Dahab", name_ar: null, slug: "dahab" } },
    ]);
  });

  it("changes or clears the Arabic name on rename", async () => {
    await expect(
      renameDestination(null, form({ id: ID, name: "Siwa Oasis", nameAr: "واحة سيوة" })),
    ).resolves.toEqual({ ok: true, data: undefined });
    await renameDestination(null, form({ id: ID, name: "Siwa Oasis", nameAr: "" }));
    expect(written).toEqual([
      { op: "update", row: { name: "Siwa Oasis", name_ar: "واحة سيوة" } },
      { op: "update", row: { name: "Siwa Oasis", name_ar: null } },
    ]);
  });

  it("names a taken Arabic name so the form can show it under the field", async () => {
    const taken = {
      code: "23505",
      message: 'duplicate key value violates unique constraint "destinations_name_ar_key"',
    };
    insertError = taken;
    await expect(
      createDestination(null, form({ name: "Siwa", nameAr: "سيوة", slug: "siwa-2" })),
    ).resolves.toEqual({ ok: false, code: "name_ar_taken" });
    updateError = taken;
    await expect(
      renameDestination(null, form({ id: ID, name: "Siwa", nameAr: "سيوة" })),
    ).resolves.toEqual({ ok: false, code: "name_ar_taken" });
  });
});

describe("setDestinationImage cleanup", () => {
  beforeEach(() => {
    current = { image_path: OLD_DESTINATION };
  });

  it("removes only the new upload when the guard refuses it", async () => {
    updateError = refused;
    await expect(setDestinationImage({ id: ID, path: NEW_DESTINATION })).resolves.toEqual({
      ok: false,
      code: "upload_missing",
    });
    expect(removed).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith([NEW_DESTINATION]);
  });

  it("never removes the file the row already uses, even when the save is refused", async () => {
    updateError = refused;
    await setDestinationImage({ id: ID, path: OLD_DESTINATION });
    expect(removed).not.toHaveBeenCalled();
  });

  it("confirms the new upload, then removes the replaced file after the new path is saved", async () => {
    await expect(setDestinationImage({ id: ID, path: NEW_DESTINATION })).resolves.toEqual({
      ok: true,
      data: undefined,
    });
    expect(confirmed).toHaveBeenCalledWith([NEW_DESTINATION]);
    expect(removed).toHaveBeenCalledWith([OLD_DESTINATION]);
  });

  it("keeps the file when the same path is saved again", async () => {
    await setDestinationImage({ id: ID, path: OLD_DESTINATION });
    expect(removed).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("removes the old file when the image is removed, and nothing when removal is refused", async () => {
    await setDestinationImage({ id: ID, path: null });
    expect(removed).toHaveBeenCalledWith([OLD_DESTINATION]);

    removed.mockClear();
    updateError = refused;
    await setDestinationImage({ id: ID, path: null });
    expect(removed).not.toHaveBeenCalled();
  });

  it("removes the new upload when the destination row vanished, and keeps the old file", async () => {
    updatedRows = [];
    await expect(setDestinationImage({ id: ID, path: NEW_DESTINATION })).resolves.toEqual({
      ok: false,
      code: "not_found",
    });
    expect(removed).toHaveBeenCalledWith([NEW_DESTINATION]);
  });

  it("refuses a path outside the destination's folder before touching storage", async () => {
    await expect(setDestinationImage({ id: ID, path: NEW_HERO })).resolves.toEqual({
      ok: false,
      code: "upload_missing",
    });
    expect(removed).not.toHaveBeenCalled();
  });

  it("answers not_found for an unknown destination without removing anything", async () => {
    current = null;
    await expect(setDestinationImage({ id: ID, path: NEW_DESTINATION })).resolves.toEqual({
      ok: false,
      code: "not_found",
    });
    expect(removed).not.toHaveBeenCalled();
  });
});

describe("setHeroImage cleanup", () => {
  beforeEach(() => {
    current = { hero_image_path: OLD_HERO };
  });

  it("removes only the new upload when the guard refuses it", async () => {
    updateError = refused;
    await expect(setHeroImage({ path: NEW_HERO })).resolves.toEqual({
      ok: false,
      code: "upload_missing",
    });
    expect(removed).toHaveBeenCalledWith([NEW_HERO]);
  });

  it("removes the replaced file after the save and never the one still in use", async () => {
    await setHeroImage({ path: NEW_HERO });
    expect(removed).toHaveBeenCalledWith([OLD_HERO]);

    removed.mockClear();
    await setHeroImage({ path: OLD_HERO });
    expect(removed).not.toHaveBeenCalled();
  });

  it("removes the old file when the hero is removed", async () => {
    await setHeroImage({ path: null });
    expect(removed).toHaveBeenCalledWith([OLD_HERO]);
  });
});

describe("prepareContentImageUpload", () => {
  it("reserves a fresh, signed path in the hero's own name format", async () => {
    const input = { target: "hero", contentType: "image/jpeg", byteSize: 1000 };
    const first = await prepareContentImageUpload(input);
    const second = await prepareContentImageUpload(input);
    if (!first.ok || !second.ok) throw new Error("expected paths");
    expect(isHeroImagePath(first.data.path)).toBe(true);
    expect(first.data.path).not.toBe(second.data.path);
    expect(first.data.url).toBe("https://r2.test/signed");
    // Spec 0021 security review: replaced or abandoned images past the hold are swept first.
    expect(staleRemoved).toHaveBeenCalledTimes(2);
  });

  it("reserves a destination image in the destination's own folder", async () => {
    current = { id: ID };
    const prepared = await prepareContentImageUpload({
      target: "destination",
      id: ID,
      contentType: "image/jpeg",
      byteSize: 1000,
    });
    expect(prepared.ok && prepared.data.path).toMatch(
      new RegExp(`^destinations/${ID}/[0-9a-f-]{36}\\.jpg$`),
    );
  });

  it("refuses a PNG before any path exists", async () => {
    await expect(
      prepareContentImageUpload({ target: "hero", contentType: "image/png", byteSize: 1000 }),
    ).resolves.toEqual({ ok: false, code: "invalid_type" });
  });
});
