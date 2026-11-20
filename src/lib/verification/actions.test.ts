import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0006 slice 08b, AC-15, AC-17, AC-19: approving with unchecked items asks first; a Suspended
// save syncs the login's ban every time (so a retry after ban_sync_failed converges); an item save
// reports a cleared mark; documents get fresh paths in the agency folder, a refused save removes
// only an upload nothing uses, a replaced or removed document's file is deleted after the save, and
// a document opens only through a 60 second signed link.

const AGENCY = "a0000000-0000-4000-8000-000000000901";
const OLD_DOC = `${AGENCY}/d0000000-0000-4000-8000-000000000001.pdf`;
const NEW_DOC = `${AGENCY}/d0000000-0000-4000-8000-000000000002.png`;

type Row = Record<string, unknown>;
const state = {
  agency: null as Row | null,
  record: null as Row | null,
  items: [] as Row[],
  item: null as Row | null,
  docRefs: [] as Row[],
  updateError: null as { code: string; message: string } | null,
  updated: [] as Row[],
  insertError: null as { code: string; message: string } | null,
  signError: null as { name: string } | null,
  /** The stored upload's first bytes (a PNG by default, matching NEW_DOC). */
  fileHead: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as number[] | null,
};
const writes = vi.fn<(table: string, kind: string, values: Row) => void>();
const removed = vi.fn<(paths: string[]) => Promise<{ error: null }>>(async () => ({ error: null }));
const signed = vi.fn(async (path: string, seconds: number) =>
  state.signError
    ? { data: null, error: state.signError }
    : { data: { signedUrl: `https://storage.test/${path}?t=${seconds}` }, error: null },
);
const syncBans = vi.fn<(ids: string[]) => Promise<boolean>>(async () => true);

function from(table: string) {
  const read = () => {
    if (table === "agencies") return state.agency;
    if (table === "agency_verifications") return state.record;
    return state.item;
  };
  const chain = {
    eq: () => chain,
    in: async () => ({ data: state.docRefs, error: null }),
    maybeSingle: async () => ({ data: read(), error: null }),
    then: (resolve: (value: { data: Row[]; error: null }) => void) =>
      resolve({ data: table === "agency_verification_items" ? state.items : [], error: null }),
  };
  return {
    select: () => chain,
    update: (values: Row) => {
      writes(table, "update", values);
      const result = async () =>
        state.updateError
          ? { data: null, error: state.updateError }
          : { data: state.updated, error: null };
      const updateChain = { eq: () => updateChain, is: () => updateChain, select: result };
      return updateChain;
    },
    insert: (values: Row) => {
      writes(table, "insert", values);
      return {
        select: () => ({
          single: async () =>
            state.insertError
              ? { data: null, error: state.insertError }
              : { data: { id: "i1", checked_at: values.checked_at ?? null }, error: null },
        }),
      };
    },
  };
}

const supabase = {
  from,
  storage: {
    from: () => ({
      remove: removed,
      createSignedUrl: signed,
      download: async () =>
        state.fileHead
          ? { data: new Blob([new Uint8Array(state.fileHead)]), error: null }
          : { data: null, error: { name: "StorageError" } },
    }),
  },
};

vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ ok: true, staff: { userId: "u1" }, supabase }),
}));
vi.mock("@/lib/auth/access-sync", () => ({ syncAccessBans: (ids: string[]) => syncBans(ids) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

const {
  openVerificationDocument,
  prepareVerificationDocument,
  removeVerificationDocument,
  saveAgencyVerification,
  saveVerificationItem,
  setVerificationDocument,
} = await import("./actions");

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

beforeEach(() => {
  state.agency = { id: AGENCY, login: [{ user_id: "login-1" }] };
  state.record = { status: "under_review" };
  state.items = [];
  state.item = null;
  state.docRefs = [];
  state.updateError = null;
  state.updated = [{ agency_id: AGENCY, checked_at: null }];
  state.insertError = null;
  state.signError = null;
  state.fileHead = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  writes.mockClear();
  removed.mockClear();
  signed.mockClear();
  syncBans.mockReset();
  syncBans.mockResolvedValue(true);
});

describe("saveAgencyVerification (AC-15, AC-16, AC-19)", () => {
  it("refuses approving with an unchecked requirement, and approves once all are checked", async () => {
    state.items = [{ requirement: "tourism_license", checked_at: "2026-11-20T10:00:00Z" }];
    const refused = await saveAgencyVerification(
      null,
      form({ agencyId: AGENCY, status: "approved", notes: "", confirmUnchecked: "on" }),
    );
    expect(refused).toEqual({ ok: false, code: "unchecked_items" });
    expect(writes).not.toHaveBeenCalled();

    state.items = [
      "tourism_license",
      "commercial_registration",
      "company_identity",
      "office_contact",
      "authorized_representative",
    ].map((requirement) => ({ requirement, checked_at: "2026-11-20T10:00:00Z" }));
    const saved = await saveAgencyVerification(
      null,
      form({ agencyId: AGENCY, status: "approved", notes: "" }),
    );
    expect(saved).toEqual({ ok: true, data: { status: "approved" } });
    expect(writes).toHaveBeenCalledWith("agency_verifications", "update", {
      status: "approved",
      notes: null,
    });
    expect(syncBans).not.toHaveBeenCalled();
  });

  it("syncs the login's ban on every Suspended save and reports a failed sync", async () => {
    const suspend = form({ agencyId: AGENCY, status: "suspended", notes: "" });
    await expect(saveAgencyVerification(null, suspend)).resolves.toMatchObject({ ok: true });
    expect(syncBans).toHaveBeenCalledWith(["login-1"]);

    state.record = { status: "suspended" };
    syncBans.mockResolvedValueOnce(false);
    await expect(saveAgencyVerification(null, suspend)).resolves.toEqual({
      ok: false,
      code: "ban_sync_failed",
    });
    expect(syncBans).toHaveBeenCalledTimes(2);
  });

  it("passes the database's approval refusal through", async () => {
    state.record = { status: "approved" };
    state.updateError = { code: "P0001", message: "unchecked_items" };
    await expect(
      saveAgencyVerification(null, form({ agencyId: AGENCY, status: "approved", notes: "x" })),
    ).resolves.toEqual({ ok: false, code: "unchecked_items" });
  });

  it("returns not_found for a missing record", async () => {
    state.record = null;
    await expect(
      saveAgencyVerification(null, form({ agencyId: AGENCY, status: "rejected", notes: "" })),
    ).resolves.toEqual({ ok: false, code: "not_found" });
  });
});

describe("saveVerificationItem (AC-15)", () => {
  it("creates the item with the mark when none exists", async () => {
    const result = await saveVerificationItem(
      null,
      form({ agencyId: AGENCY, requirement: "tourism_license", value: "TL 1", checked: "on" }),
    );
    expect(result).toEqual({ ok: true, data: { checked: true, cleared: false } });
    const [, kind, values] = writes.mock.calls[0]!;
    expect(kind).toBe("insert");
    expect(values).toMatchObject({
      agency_id: AGENCY,
      requirement: "tourism_license",
      value: "TL 1",
    });
    expect(values.checked_at).toEqual(expect.any(String));
  });

  it("reports when a changed value cleared a requested mark", async () => {
    state.item = { id: "i1", value: "TL 1", checked_at: "2026-11-20T10:00:00Z" };
    state.updated = [{ id: "i1", checked_at: null }];
    const result = await saveVerificationItem(
      null,
      form({ agencyId: AGENCY, requirement: "tourism_license", value: "TL 2", checked: "on" }),
    );
    expect(result).toEqual({ ok: true, data: { checked: false, cleared: true } });
  });

  it("refuses a requirement that is not configured before any write", async () => {
    await expect(
      saveVerificationItem(null, form({ agencyId: AGENCY, requirement: "bank", value: "" })),
    ).resolves.toEqual({ ok: false, code: "unknown_requirement" });
    expect(writes).not.toHaveBeenCalled();
  });
});

describe("verification documents (AC-17)", () => {
  it("prepares a fresh path in the agency folder, named by type", async () => {
    const result = await prepareVerificationDocument({
      agencyId: AGENCY,
      requirement: "company_identity",
      contentType: "application/pdf",
      byteSize: 5000,
    });
    expect(result.ok && result.data.path).toMatch(new RegExp(`^${AGENCY}/[0-9a-f-]{36}\\.pdf$`));
  });

  it("refuses a file over 10 MiB before any path exists", async () => {
    await expect(
      prepareVerificationDocument({
        agencyId: AGENCY,
        requirement: "company_identity",
        contentType: "application/pdf",
        byteSize: 10 * 1024 * 1024 + 1,
      }),
    ).resolves.toEqual({ ok: false, code: "too_large" });
  });

  it("deletes the replaced file after the new path is saved", async () => {
    state.item = { id: "i1", document_path: OLD_DOC };
    state.updated = [{ id: "i1" }];
    const result = await setVerificationDocument({
      agencyId: AGENCY,
      requirement: "company_identity",
      path: NEW_DOC,
    });
    expect(result).toEqual({ ok: true, data: undefined });
    expect(writes).toHaveBeenCalledWith("agency_verification_items", "update", {
      document_path: NEW_DOC,
    });
    expect(removed).toHaveBeenCalledWith([OLD_DOC]);
  });

  it("on a refused save removes the new upload only when nothing uses it", async () => {
    state.item = { id: "i1", document_path: OLD_DOC };
    state.updateError = { code: "P0001", message: "upload_missing" };
    await expect(
      setVerificationDocument({ agencyId: AGENCY, requirement: "company_identity", path: NEW_DOC }),
    ).resolves.toEqual({ ok: false, code: "upload_missing" });
    expect(removed).toHaveBeenCalledWith([NEW_DOC]);

    removed.mockClear();
    state.docRefs = [{ document_path: NEW_DOC }];
    await setVerificationDocument({
      agencyId: AGENCY,
      requirement: "company_identity",
      path: NEW_DOC,
    });
    expect(removed).not.toHaveBeenCalled();
  });

  it("refuses a file whose bytes do not match its extension, and removes the upload", async () => {
    state.item = { id: "i1", document_path: OLD_DOC };
    state.fileHead = [0x3c, 0x68, 0x74, 0x6d, 0x6c]; // "<html", labelled image/png
    await expect(
      setVerificationDocument({ agencyId: AGENCY, requirement: "company_identity", path: NEW_DOC }),
    ).resolves.toEqual({ ok: false, code: "invalid_type" });
    expect(writes).not.toHaveBeenCalled();
    expect(removed).toHaveBeenCalledWith([NEW_DOC]);
  });

  it("changes nothing when another admin replaced the document first", async () => {
    state.item = { id: "i1", document_path: OLD_DOC };
    state.updated = [];
    await expect(
      setVerificationDocument({ agencyId: AGENCY, requirement: "company_identity", path: NEW_DOC }),
    ).resolves.toEqual({ ok: false, code: "item_changed" });
    expect(removed).toHaveBeenCalledWith([NEW_DOC]);
    expect(removed).not.toHaveBeenCalledWith([OLD_DOC]);
  });

  it("removes a document's path, then its file", async () => {
    state.item = { id: "i1", document_path: OLD_DOC };
    state.updated = [{ id: "i1" }];
    await expect(
      removeVerificationDocument({ agencyId: AGENCY, requirement: "company_identity" }),
    ).resolves.toEqual({ ok: true, data: undefined });
    expect(writes).toHaveBeenCalledWith("agency_verification_items", "update", {
      document_path: null,
    });
    expect(removed).toHaveBeenCalledWith([OLD_DOC]);
  });

  it("opens a document only through a 60 second signed link", async () => {
    state.item = { id: "i1", document_path: OLD_DOC };
    const result = await openVerificationDocument({
      agencyId: AGENCY,
      requirement: "company_identity",
    });
    expect(signed).toHaveBeenCalledWith(OLD_DOC, 60);
    expect(result).toEqual({ ok: true, data: { url: `https://storage.test/${OLD_DOC}?t=60` } });

    state.item = { id: "i1", document_path: null };
    await expect(
      openVerificationDocument({ agencyId: AGENCY, requirement: "company_identity" }),
    ).resolves.toEqual({ ok: false, code: "not_found" });
  });
});
