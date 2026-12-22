import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0006 AC-7, AC-8: the profile form never writes refused text; a refused logo or media save
// hands its uploads back for removal (spec 0027: the database releases only files nothing uses,
// pgTAP 177); a replaced logo's old file is removed after the new path is saved; limits are checked
// before a path is reserved; a saved upload is confirmed in storage first.

const AGENCY = "a0000000-0000-4000-8000-000000000801";
const OLD_LOGO = `agencies/${AGENCY}/logo-e0000000-0000-4000-8000-000000000001.png`;
const NEW_LOGO = `agencies/${AGENCY}/logo-e0000000-0000-4000-8000-000000000002.webp`;
const PHOTO = `agencies/${AGENCY}/e0000000-0000-4000-8000-000000000003.jpg`;

type Row = Record<string, unknown>;
const state = {
  agency: null as Row | null,
  mediaCount: 0,
  updateError: null as { code: string; message: string } | null,
  updatedRows: [] as { id: string }[],
  insertError: null as { code: string; message: string } | null,
};
const updates = vi.fn<(table: string, values: Row) => void>();
// Spec 0027: the storage door. reserveUploads signs one ticket per file it is given.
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
      data: files.map((file) => ({
        path: file.path,
        url: `https://r2.test/${file.path}`,
        headers: {},
      })),
    };
  },
  confirmUploads: async (paths: string[]) => confirmed(paths),
  removeMediaFiles: async (_supabase: unknown, paths: string[]) => removed(paths),
  removeStaleUploads: async () => staleRemoved(),
}));

function from(table: string) {
  return {
    select: (_columns?: string, options?: { head?: boolean }) => ({
      eq: () =>
        options?.head
          ? { eq: async () => ({ count: state.mediaCount, error: null }) }
          : {
              maybeSingle: async () => ({
                data: table === "agencies" ? state.agency : null,
                error: null,
              }),
            },
    }),
    update: (values: Row) => {
      updates(table, values);
      return {
        eq: () => ({
          select: async () =>
            state.updateError
              ? { data: null, error: state.updateError }
              : { data: state.updatedRows, error: null },
        }),
      };
    },
    insert: () => ({
      select: () => ({
        single: async () =>
          state.insertError
            ? { data: null, error: state.insertError }
            : { data: { id: "m1" }, error: null },
      }),
    }),
  };
}

const supabase = { from };

// Spec 0014: the caller's role and agency for the logo and media actions (admin by default).
const caller = { role: "admin" as "admin" | "agency", agencyId: null as string | null };
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ ok: true, staff: { userId: "u1" }, supabase }),
  requireStaff: async () => ({
    ok: true,
    staff: {
      userId: "u1",
      role: caller.role,
      agency: caller.agencyId ? { id: caller.agencyId, slug: "a", name: "A", nameAr: null } : null,
    },
    supabase,
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

const {
  addAgencyMedia,
  prepareAgencyLogoUpload,
  prepareAgencyMediaUpload,
  setAgencyLogo,
  updateAgencyProfile,
} = await import("./actions");

const refused = { code: "P0001", message: "upload_missing" };

beforeEach(() => {
  state.agency = { id: AGENCY, logo_path: OLD_LOGO };
  state.mediaCount = 0;
  state.updateError = null;
  state.updatedRows = [{ id: AGENCY }];
  state.insertError = null;
  updates.mockClear();
  removed.mockClear();
  confirmed.mockClear();
  reserved.mockClear();
  staleRemoved.mockClear();
});

function profileForm(fields: Record<string, string>): FormData {
  const form = new FormData();
  form.set("id", AGENCY);
  for (const [key, value] of Object.entries({
    about: "",
    officeArea: "",
    foundedYear: "",
    ...fields,
  })) {
    form.set(key, value);
  }
  return form;
}

describe("updateAgencyProfile (AC-7)", () => {
  it("writes the trimmed profile in one update", async () => {
    await expect(
      updateAgencyProfile(
        null,
        profileForm({ about: " Dive centre. ", officeArea: "Dahab", foundedYear: "2004" }),
      ),
    ).resolves.toEqual({ ok: true, data: undefined });
    expect(updates).toHaveBeenCalledWith("agencies", {
      about: "Dive centre.",
      office_area: "Dahab",
      founded_year: 2004,
    });
  });

  it("refuses contact details before anything is written", async () => {
    await expect(
      updateAgencyProfile(null, profileForm({ about: "WhatsApp 0100 123 4567" })),
    ).resolves.toEqual({ ok: false, code: "contact_in_text" });
    expect(updates).not.toHaveBeenCalled();
  });

  it("maps the database's own refusal and a vanished agency", async () => {
    state.updateError = { code: "P0001", message: "contact_in_text" };
    await expect(updateAgencyProfile(null, profileForm({ about: "Fine text" }))).resolves.toEqual({
      ok: false,
      code: "contact_in_text",
    });
    state.updateError = null;
    state.updatedRows = [];
    await expect(updateAgencyProfile(null, profileForm({}))).resolves.toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

describe("logo uploads (AC-7)", () => {
  it("reserves a fresh logo path named after the encoded type, for its exact type and size", async () => {
    const png = await prepareAgencyLogoUpload({
      agencyId: AGENCY,
      contentType: "image/png",
      byteSize: 4000,
    });
    expect(png.ok && png.data.path).toMatch(
      new RegExp(`^agencies/${AGENCY}/logo-[0-9a-f-]{36}\\.png$`),
    );
    expect(png.ok && png.data.url).toContain("https://r2.test/");
    expect(reserved).toHaveBeenCalledWith([
      { path: png.ok ? png.data.path : "", contentType: "image/png", byteSize: 4000 },
    ]);
    // Spec 0027 security review: an admin sweeps too; the database takes only rows past the
    // 30 minute hold, so the agency's own pending uploads stay.
    expect(staleRemoved).toHaveBeenCalledOnce();
    const webp = await prepareAgencyLogoUpload({
      agencyId: AGENCY,
      contentType: "image/webp",
      byteSize: 4000,
    });
    expect(webp.ok && webp.data.path.endsWith(".webp")).toBe(true);
  });

  it("refuses SVG and files over 1 MiB before any path is reserved, and unknown agencies", async () => {
    await expect(
      prepareAgencyLogoUpload({ agencyId: AGENCY, contentType: "image/svg+xml", byteSize: 4000 }),
    ).resolves.toEqual({ ok: false, code: "invalid_type" });
    await expect(
      prepareAgencyLogoUpload({
        agencyId: AGENCY,
        contentType: "image/png",
        byteSize: 1024 * 1024 + 1,
      }),
    ).resolves.toEqual({ ok: false, code: "too_large" });
    state.agency = null;
    await expect(
      prepareAgencyLogoUpload({ agencyId: AGENCY, contentType: "image/png", byteSize: 4000 }),
    ).resolves.toEqual({ ok: false, code: "not_found" });
    expect(reserved).not.toHaveBeenCalled();
  });
});

describe("setAgencyLogo cleanup (AC-7)", () => {
  it("hands back only the new upload when the guard refuses it", async () => {
    state.updateError = refused;
    await expect(setAgencyLogo({ agencyId: AGENCY, path: NEW_LOGO })).resolves.toEqual({
      ok: false,
      code: "upload_missing",
    });
    expect(confirmed).toHaveBeenCalledWith([NEW_LOGO]);
    expect(removed).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith([NEW_LOGO]);
  });

  it("confirms the new upload, then removes the replaced file after the new path is saved", async () => {
    await expect(setAgencyLogo({ agencyId: AGENCY, path: NEW_LOGO })).resolves.toEqual({
      ok: true,
      data: undefined,
    });
    expect(confirmed).toHaveBeenCalledWith([NEW_LOGO]);
    expect(updates).toHaveBeenCalledWith("agencies", { logo_path: NEW_LOGO });
    expect(removed).toHaveBeenCalledWith([OLD_LOGO]);
  });

  it("keeps the file when the same path is saved again, and removes it when the logo is removed", async () => {
    await setAgencyLogo({ agencyId: AGENCY, path: OLD_LOGO });
    expect(removed).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
    await setAgencyLogo({ agencyId: AGENCY, path: null });
    expect(removed).toHaveBeenCalledWith([OLD_LOGO]);
  });

  it("removes the new upload when the agency vanished, and refuses a foreign path untouched", async () => {
    state.agency = null;
    await expect(setAgencyLogo({ agencyId: AGENCY, path: NEW_LOGO })).resolves.toEqual({
      ok: false,
      code: "not_found",
    });
    expect(removed).toHaveBeenCalledWith([NEW_LOGO]);
    removed.mockClear();
    const foreign =
      "agencies/a0000000-0000-4000-8000-000000000802/logo-e0000000-0000-4000-8000-000000000002.png";
    await expect(setAgencyLogo({ agencyId: AGENCY, path: foreign })).resolves.toEqual({
      ok: false,
      code: "upload_missing",
    });
    expect(removed).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
    expect(updates).not.toHaveBeenCalled();
  });
});

describe("agency media (AC-8)", () => {
  it("checks the limit before reserving a path, with a poster for videos", async () => {
    state.mediaCount = 25;
    await expect(
      prepareAgencyMediaUpload({
        agencyId: AGENCY,
        kind: "photo",
        contentType: "image/jpeg",
        byteSize: 1000,
      }),
    ).resolves.toEqual({ ok: false, code: "media_limit" });
    expect(reserved).not.toHaveBeenCalled();
    state.mediaCount = 5;
    await expect(
      prepareAgencyMediaUpload({
        agencyId: AGENCY,
        kind: "video",
        contentType: "video/mp4",
        byteSize: 1000,
        posterBytes: 300,
      }),
    ).resolves.toEqual({ ok: false, code: "media_limit" });
    expect(reserved).not.toHaveBeenCalled();
    state.mediaCount = 4;
    const video = await prepareAgencyMediaUpload({
      agencyId: AGENCY,
      kind: "video",
      contentType: "video/mp4",
      byteSize: 1000,
      posterBytes: 300,
    });
    expect(video.ok).toBe(true);
    if (video.ok) {
      const path = video.data.file.path;
      expect(path).toMatch(new RegExp(`^agencies/${AGENCY}/[0-9a-f-]{36}\\.mp4$`));
      expect(video.data.poster?.path).toBe(path.replace(/\.mp4$/, "-poster.jpg"));
      expect(reserved).toHaveBeenCalledWith([
        { path, contentType: "video/mp4", byteSize: 1000 },
        { path: path.replace(/\.mp4$/, "-poster.jpg"), contentType: "image/jpeg", byteSize: 300 },
      ]);
    }
  });

  it("hands a refused upload back for removal (the database keeps files in use)", async () => {
    const photo = { agencyId: AGENCY, kind: "photo", path: PHOTO, width: 1600, height: 1200 };
    state.insertError = refused;
    await expect(addAgencyMedia(photo)).resolves.toEqual({ ok: false, code: "upload_missing" });
    expect(confirmed).toHaveBeenCalledWith([PHOTO]);
    expect(removed).toHaveBeenCalledWith([PHOTO]);
  });

  it("confirms the file and keeps it when the insert succeeds", async () => {
    await expect(
      addAgencyMedia({ agencyId: AGENCY, kind: "photo", path: PHOTO, width: 1600, height: 1200 }),
    ).resolves.toEqual({ ok: true, data: { id: "m1" } });
    expect(confirmed).toHaveBeenCalledWith([PHOTO]);
    expect(removed).not.toHaveBeenCalled();
  });
});

describe("an agency login's own logo and media (spec 0014)", () => {
  beforeEach(() => {
    caller.role = "agency";
    caller.agencyId = AGENCY;
    state.agency = { id: AGENCY, logo_path: null };
    state.mediaCount = 0;
  });
  afterEach(() => {
    caller.role = "admin";
    caller.agencyId = null;
  });

  it("prepares uploads and a logo for its own agency", async () => {
    const media = await prepareAgencyMediaUpload({
      agencyId: AGENCY,
      kind: "photo",
      contentType: "image/jpeg",
      byteSize: 1000,
    });
    expect(media.ok).toBe(true);
    const logo = await prepareAgencyLogoUpload({
      agencyId: AGENCY,
      contentType: "image/png",
      byteSize: 1000,
    });
    expect(logo.ok).toBe(true);
    // Its own unused uploads past the 30 minute hold go first (the database allows 4).
    expect(staleRemoved).toHaveBeenCalledTimes(2);
  });

  it("is refused for another agency before anything is read", async () => {
    const other = "a0000000-0000-4000-8000-000000000802";
    expect(await prepareAgencyMediaUpload({ agencyId: other, kind: "photo" })).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(await setAgencyLogo({ agencyId: other, path: null })).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(updates).not.toHaveBeenCalled();
  });
});
