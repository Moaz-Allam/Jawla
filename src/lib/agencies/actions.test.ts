import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0006 AC-7, AC-8: the profile form never writes refused text; a refused logo or media save
// removes only uploads nothing uses (an agency media row or any logo counts as a use); a replaced
// logo's old file is removed after the new path is saved; limits are checked before a path exists.

const AGENCY = "a0000000-0000-4000-8000-000000000801";
const OLD_LOGO = `agencies/${AGENCY}/logo-e0000000-0000-4000-8000-000000000001.png`;
const NEW_LOGO = `agencies/${AGENCY}/logo-e0000000-0000-4000-8000-000000000002.webp`;
const PHOTO = `agencies/${AGENCY}/e0000000-0000-4000-8000-000000000003.jpg`;

type Row = Record<string, unknown>;
const state = {
  agency: null as Row | null,
  mediaRefs: [] as { storage_path: string; poster_path: string | null }[],
  logoRefs: [] as { logo_path: string | null }[],
  mediaCount: 0,
  updateError: null as { code: string; message: string } | null,
  updatedRows: [] as { id: string }[],
  insertError: null as { code: string; message: string } | null,
};
const updates = vi.fn<(table: string, values: Row) => void>();
const removed = vi.fn<(paths: string[]) => Promise<{ error: null }>>(async () => ({ error: null }));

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
      or: async () => ({ data: state.mediaRefs, error: null }),
      in: async () => ({ data: state.logoRefs, error: null }),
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

const supabase = {
  from,
  storage: { from: () => ({ remove: removed, list: async () => ({ data: [], error: null }) }) },
};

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
  state.mediaRefs = [];
  state.logoRefs = [];
  state.mediaCount = 0;
  state.updateError = null;
  state.updatedRows = [{ id: AGENCY }];
  state.insertError = null;
  updates.mockClear();
  removed.mockClear();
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
  it("hands out a fresh logo path named after the encoded type", async () => {
    const png = await prepareAgencyLogoUpload({
      agencyId: AGENCY,
      contentType: "image/png",
      byteSize: 4000,
    });
    expect(png.ok && png.data.path).toMatch(
      new RegExp(`^agencies/${AGENCY}/logo-[0-9a-f-]{36}\\.png$`),
    );
    const webp = await prepareAgencyLogoUpload({
      agencyId: AGENCY,
      contentType: "image/webp",
      byteSize: 4000,
    });
    expect(webp.ok && webp.data.path.endsWith(".webp")).toBe(true);
  });

  it("refuses SVG and files over 1 MiB before any path exists, and unknown agencies", async () => {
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
  });
});

describe("setAgencyLogo cleanup (AC-7)", () => {
  it("removes only the new upload when the guard refuses it", async () => {
    state.updateError = refused;
    await expect(setAgencyLogo({ agencyId: AGENCY, path: NEW_LOGO })).resolves.toEqual({
      ok: false,
      code: "upload_missing",
    });
    expect(removed).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith([NEW_LOGO]);
  });

  it("never removes a refused upload that a logo or a media row already uses", async () => {
    state.updateError = refused;
    state.logoRefs = [{ logo_path: NEW_LOGO }];
    await setAgencyLogo({ agencyId: AGENCY, path: NEW_LOGO });
    expect(removed).not.toHaveBeenCalled();
  });

  it("removes the replaced file after the new path is saved", async () => {
    await expect(setAgencyLogo({ agencyId: AGENCY, path: NEW_LOGO })).resolves.toEqual({
      ok: true,
      data: undefined,
    });
    expect(updates).toHaveBeenCalledWith("agencies", { logo_path: NEW_LOGO });
    expect(removed).toHaveBeenCalledWith([OLD_LOGO]);
  });

  it("keeps the file when the same path is saved again, and removes it when the logo is removed", async () => {
    await setAgencyLogo({ agencyId: AGENCY, path: OLD_LOGO });
    expect(removed).not.toHaveBeenCalled();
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
    expect(updates).not.toHaveBeenCalled();
  });
});

describe("agency media (AC-8)", () => {
  it("checks the limit before handing out a path, with a poster path for videos", async () => {
    state.mediaCount = 25;
    await expect(
      prepareAgencyMediaUpload({
        agencyId: AGENCY,
        kind: "photo",
        contentType: "image/jpeg",
        byteSize: 1000,
      }),
    ).resolves.toEqual({ ok: false, code: "media_limit" });
    state.mediaCount = 5;
    await expect(
      prepareAgencyMediaUpload({
        agencyId: AGENCY,
        kind: "video",
        contentType: "video/mp4",
        byteSize: 1000,
      }),
    ).resolves.toEqual({ ok: false, code: "media_limit" });
    state.mediaCount = 4;
    const video = await prepareAgencyMediaUpload({
      agencyId: AGENCY,
      kind: "video",
      contentType: "video/mp4",
      byteSize: 1000,
    });
    expect(video.ok).toBe(true);
    if (video.ok) {
      expect(video.data.path).toMatch(new RegExp(`^agencies/${AGENCY}/[0-9a-f-]{36}\\.mp4$`));
      expect(video.data.posterPath).toBe(video.data.path.replace(/\.mp4$/, "-poster.jpg"));
    }
  });

  it("removes a refused upload, but never one a media row or a logo uses", async () => {
    const photo = { agencyId: AGENCY, kind: "photo", path: PHOTO, width: 1600, height: 1200 };
    state.insertError = refused;
    await expect(addAgencyMedia(photo)).resolves.toEqual({ ok: false, code: "upload_missing" });
    expect(removed).toHaveBeenCalledWith([PHOTO]);

    removed.mockClear();
    state.insertError = {
      code: "23505",
      message: 'duplicate key value violates unique constraint "agency_media_storage_path_key"',
    };
    state.mediaRefs = [{ storage_path: PHOTO, poster_path: null }];
    await expect(addAgencyMedia(photo)).resolves.toEqual({ ok: false, code: "already_added" });
    expect(removed).not.toHaveBeenCalled();
  });

  it("keeps the file when the insert succeeds", async () => {
    await expect(
      addAgencyMedia({ agencyId: AGENCY, kind: "photo", path: PHOTO, width: 1600, height: 1200 }),
    ).resolves.toEqual({ ok: true, data: { id: "m1" } });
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
