import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0021: media uploads go to Cloudflare R2. The database reserves and confirms each file and
// decides which files may be deleted; these helpers sign the uploads, look the files up in R2, and
// delete only what the database released. A failure to remove files never throws.

vi.mock("server-only", () => ({}));
const warn = vi.fn();
const error = vi.fn();
vi.mock("@/lib/observability/logger", () => ({ logger: { warn, error } }));

class R2NotConfiguredError extends Error {}
const settings = { endpoint: new URL("https://r2.test"), region: "auto", bucket: "b" };
const r2Settings = vi.fn(() => settings);
const signUpload = vi.fn((key: string) => ({
  url: `https://r2.test/b/${key}?sig`,
  headers: { "content-type": "image/jpeg" },
}));
const headR2Object = vi.fn();
const deleteR2Object = vi.fn(async () => undefined);
vi.mock("@/lib/storage/r2", () => ({
  R2NotConfiguredError,
  r2Settings,
  signUpload,
  headR2Object,
  deleteR2Object,
}));

const adminRpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ schema: () => ({ rpc: adminRpc }) }),
}));

const { confirmUploads, releaseTripFolder, removeMediaFiles, removeStaleUploads, reserveUploads } =
  await import("./server");

type RpcResult = { data?: unknown; error: { code?: string; message?: string } | null };

function client(results: Record<string, RpcResult | RpcResult[]>) {
  const calls: { fn: string; args: unknown }[] = [];
  const counters: Record<string, number> = {};
  const rpc = vi.fn(async (fn: string, args?: unknown) => {
    calls.push({ fn, args });
    const entry = results[fn] ?? { data: null, error: null };
    if (!Array.isArray(entry)) return entry;
    const index = counters[fn] ?? 0;
    counters[fn] = index + 1;
    return entry[Math.min(index, entry.length - 1)];
  });
  return { supabase: { schema: () => ({ rpc }) }, calls };
}

const TRIP = "b0000000-0000-4000-8000-000000000001";
const photo = { path: `trips/${TRIP}/a.jpg`, contentType: "image/jpeg", byteSize: 1000 };
const poster = { path: `trips/${TRIP}/a-poster.jpg`, contentType: "image/jpeg", byteSize: 500 };

beforeEach(() => {
  vi.clearAllMocks();
  r2Settings.mockImplementation(() => settings);
});

describe("reserveUploads", () => {
  it("reserves every file in the caller's session and signs one upload each", async () => {
    const { supabase, calls } = client({});
    const result = await reserveUploads(supabase as never, [photo, poster], {});
    expect(calls).toEqual([
      {
        fn: "reserve_media_upload",
        args: { p_name: photo.path, p_content_type: "image/jpeg", p_byte_size: 1000 },
      },
      {
        fn: "reserve_media_upload",
        args: { p_name: poster.path, p_content_type: "image/jpeg", p_byte_size: 500 },
      },
    ]);
    expect(result.ok && result.data.map((ticket) => ticket.path)).toEqual([
      photo.path,
      poster.path,
    ]);
    expect(signUpload).toHaveBeenCalledWith(photo.path, "image/jpeg", 1000, settings);
  });

  it("returns the database's refusal and releases what it already reserved", async () => {
    const { supabase, calls } = client({
      reserve_media_upload: [
        { error: null },
        { error: { code: "P0001", message: "upload_limit" } },
      ],
      release_media_files: { data: [photo.path], error: null },
    });
    const result = await reserveUploads(supabase as never, [photo, poster], {});
    expect(result).toEqual({ ok: false, code: "upload_limit" });
    expect(calls.at(-1)).toEqual({ fn: "release_media_files", args: { p_names: [photo.path] } });
    expect(deleteR2Object).toHaveBeenCalledWith(photo.path, settings);
    expect(signUpload).not.toHaveBeenCalled();
  });

  it("maps a refused folder to forbidden", async () => {
    const { supabase } = client({
      reserve_media_upload: { error: { code: "42501", message: "Not allowed." } },
    });
    expect(await reserveUploads(supabase as never, [photo], {})).toEqual({
      ok: false,
      code: "forbidden",
    });
  });

  it("refuses before reserving anything when storage is not configured", async () => {
    r2Settings.mockImplementation(() => {
      throw new R2NotConfiguredError("R2 is not configured.");
    });
    const { supabase, calls } = client({});
    expect(await reserveUploads(supabase as never, [photo], {})).toEqual({
      ok: false,
      code: "upload_unavailable",
    });
    expect(calls).toEqual([]);
  });
});

describe("confirmUploads", () => {
  it("confirms each file with its type and size as R2 stores them", async () => {
    headR2Object.mockResolvedValueOnce({ size: 1000, contentType: "image/jpeg" });
    adminRpc.mockResolvedValue({ error: null });
    await confirmUploads([photo.path], {});
    expect(headR2Object).toHaveBeenCalledWith(photo.path, settings);
    expect(adminRpc).toHaveBeenCalledWith("confirm_media_upload", {
      p_name: photo.path,
      p_content_type: "image/jpeg",
      p_byte_size: 1000,
    });
  });

  it("leaves a file that never arrived unconfirmed", async () => {
    headR2Object.mockResolvedValueOnce(null);
    await confirmUploads([photo.path], {});
    expect(adminRpc).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("media: an upload is not in storage", {});
  });

  it("logs a file that differs from its reservation", async () => {
    headR2Object.mockResolvedValueOnce({ size: 9, contentType: "image/png" });
    adminRpc.mockResolvedValue({ error: { code: "P0001", message: "upload_missing" } });
    await confirmUploads([photo.path], {});
    expect(warn).toHaveBeenCalledWith("media: an upload does not match its reservation", {
      code: "upload_missing",
    });
  });

  it("never confirms a file stored with an encoding or a download disposition (security review)", async () => {
    headR2Object
      .mockResolvedValueOnce({
        size: 1000,
        contentType: "image/jpeg",
        contentEncoding: "gzip",
        contentDisposition: null,
      })
      .mockResolvedValueOnce({
        size: 500,
        contentType: "image/jpeg",
        contentEncoding: null,
        contentDisposition: "attachment",
      });
    await confirmUploads([photo.path, poster.path], {});
    expect(adminRpc).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith("media: an upload carries a header the site never sets", {});
  });

  it("still checks the poster when the video's lookup fails (slice review)", async () => {
    headR2Object.mockRejectedValueOnce(new Error("R2 HEAD failed (500).")).mockResolvedValueOnce({
      size: 500,
      contentType: "image/jpeg",
      contentEncoding: null,
      contentDisposition: null,
    });
    adminRpc.mockResolvedValue({ error: null });
    await confirmUploads([photo.path, poster.path], {});
    expect(error).toHaveBeenCalledWith("media: confirming an upload failed", {
      error: "R2 HEAD failed (500).",
    });
    expect(adminRpc).toHaveBeenCalledTimes(1);
    expect(adminRpc).toHaveBeenCalledWith("confirm_media_upload", {
      p_name: poster.path,
      p_content_type: "image/jpeg",
      p_byte_size: 500,
    });
  });
});

describe("removing files", () => {
  it("deletes in R2 only the files the database released", async () => {
    const { supabase, calls } = client({
      release_media_files: { data: [photo.path], error: null },
    });
    await removeMediaFiles(supabase as never, [photo.path, poster.path], {});
    expect(calls).toEqual([
      { fn: "release_media_files", args: { p_names: [photo.path, poster.path] } },
    ]);
    expect(deleteR2Object).toHaveBeenCalledTimes(1);
    expect(deleteR2Object).toHaveBeenCalledWith(photo.path, settings);
  });

  it("deletes nothing when the database refuses", async () => {
    const { supabase } = client({ release_media_files: { error: { code: "42501" } } });
    await removeMediaFiles(supabase as never, [photo.path], {});
    expect(deleteR2Object).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith("media: releasing files failed", { code: "42501" });
  });

  it("logs a failed R2 delete and never throws", async () => {
    deleteR2Object.mockRejectedValueOnce(new Error("R2 delete failed (500)."));
    const { supabase } = client({ release_media_files: { data: [photo.path], error: null } });
    await expect(removeMediaFiles(supabase as never, [photo.path], {})).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith("media: removing files failed", { files: 1 });
  });

  it("removes the agency's stale uploads the database released", async () => {
    const { supabase, calls } = client({
      release_stale_media_uploads: { data: [poster.path], error: null },
    });
    await removeStaleUploads(supabase as never);
    expect(calls).toEqual([{ fn: "release_stale_media_uploads", args: undefined }]);
    expect(deleteR2Object).toHaveBeenCalledWith(poster.path, settings);
  });

  it("never blocks an upload when the stale cleanup fails", async () => {
    const { supabase } = client({ release_stale_media_uploads: { error: { code: "XX000" } } });
    await expect(removeStaleUploads(supabase as never)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("media: stale upload cleanup failed", { error: "XX000" });
  });

  it("removes a deleted trip's folder through the service role", async () => {
    adminRpc.mockResolvedValue({ data: [photo.path, poster.path], error: null });
    await releaseTripFolder(TRIP);
    expect(adminRpc).toHaveBeenCalledWith("release_media_folder", { p_trip_id: TRIP });
    expect(deleteR2Object).toHaveBeenCalledTimes(2);
  });
});
