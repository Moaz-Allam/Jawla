import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0021 (slice review): the browser hands back uploads it could not finish. Only a listing
// editor may, with one or two paths, and the release runs in the caller's own session, so the
// database decides what the caller may delete.

const removeMediaFiles = vi.fn(async () => undefined);
vi.mock("./server", () => ({ removeMediaFiles }));

const session = { tag: "caller session" };
const guard = vi.fn();
vi.mock("@/lib/auth/session", () => ({ requireListingEditor: () => guard() }));

const { discardUploads } = await import("./actions");

const PATH = "trips/b0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.jpg";

beforeEach(() => {
  vi.clearAllMocks();
  guard.mockResolvedValue({ ok: true, staff: { userId: "u1", role: "agency" }, supabase: session });
});

describe("discardUploads", () => {
  it("releases the paths in the caller's own session", async () => {
    expect(await discardUploads({ paths: [PATH] })).toEqual({ ok: true, data: undefined });
    expect(removeMediaFiles).toHaveBeenCalledWith(session, [PATH], { operation: "discard" });
  });

  it("refuses anyone who is not a listing editor", async () => {
    guard.mockResolvedValue({ ok: false, code: "forbidden" });
    expect(await discardUploads({ paths: [PATH] })).toEqual({ ok: false, code: "forbidden" });
    expect(removeMediaFiles).not.toHaveBeenCalled();
  });

  it("takes one or two paths of a bounded length only", async () => {
    for (const input of [
      { paths: [] },
      { paths: [PATH, PATH, PATH] },
      { paths: ["x".repeat(201)] },
      { paths: [""] },
      { paths: "not a list" },
      null,
    ]) {
      expect(await discardUploads(input)).toEqual({ ok: false, code: "invalid_input" });
    }
    expect(removeMediaFiles).not.toHaveBeenCalled();
  });
});
