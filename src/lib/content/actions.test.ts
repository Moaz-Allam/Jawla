import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0005 AC-13: a refused save removes only the upload it just made, a replaced file is removed
// after the new path is saved, and a path the row already uses is never removed.

const ID = "d0000000-0000-4000-8000-000000000001";
const OLD_DESTINATION = `destinations/${ID}/e0000000-0000-4000-8000-000000000001.jpg`;
const NEW_DESTINATION = `destinations/${ID}/e0000000-0000-4000-8000-000000000002.jpg`;
const OLD_HERO = "site/hero-e0000000-0000-4000-8000-000000000001.jpg";
const NEW_HERO = "site/hero-e0000000-0000-4000-8000-000000000002.jpg";

let current: Record<string, string | null> | null = null;
let updateError: { code: string; message: string } | null = null;
let updatedRows: { id: string }[] = [];
const removed = vi.fn<(paths: string[]) => Promise<{ error: null }>>(async () => ({ error: null }));

const supabase = {
  from: () => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: current, error: null }) }),
      maybeSingle: async () => ({ data: current, error: null }),
    }),
    update: () => ({
      eq: () => ({
        select: async () => ({ data: updateError ? null : updatedRows, error: updateError }),
      }),
    }),
  }),
  storage: { from: () => ({ remove: removed }) },
};

vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ ok: true, staff: { userId: "a1" }, supabase }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

const { prepareContentImageUpload, setDestinationImage, setHeroImage } = await import("./actions");
const { isHeroImagePath } = await import("./schemas");

const refused = { code: "P0001", message: "upload_missing" };

beforeEach(() => {
  current = null;
  updateError = null;
  updatedRows = [{ id: ID }];
  removed.mockClear();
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

  it("removes the replaced file after the new path is saved", async () => {
    await expect(setDestinationImage({ id: ID, path: NEW_DESTINATION })).resolves.toEqual({
      ok: true,
      data: undefined,
    });
    expect(removed).toHaveBeenCalledWith([OLD_DESTINATION]);
  });

  it("keeps the file when the same path is saved again", async () => {
    await setDestinationImage({ id: ID, path: OLD_DESTINATION });
    expect(removed).not.toHaveBeenCalled();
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
  it("hands out a fresh path in the hero's own name format", async () => {
    const input = { target: "hero", contentType: "image/jpeg", byteSize: 1000 };
    const first = await prepareContentImageUpload(input);
    const second = await prepareContentImageUpload(input);
    if (!first.ok || !second.ok) throw new Error("expected paths");
    expect(isHeroImagePath(first.data.path)).toBe(true);
    expect(first.data.path).not.toBe(second.data.path);
  });

  it("refuses a PNG before any path exists", async () => {
    await expect(
      prepareContentImageUpload({ target: "hero", contentType: "image/png", byteSize: 1000 }),
    ).resolves.toEqual({ ok: false, code: "invalid_type" });
  });
});
