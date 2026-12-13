import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0023 (security review 2026-12-13): a temporary password also clears the email's sign in
// lock, so a login strangers keep locked can sign in with it on any browser. A failed unlock never
// hides the password from the admin.

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let marked: { data: unknown; error: unknown } = { data: [], error: null };
const supabase = {
  from: () => {
    const chain = {
      update: () => chain,
      eq: () => chain,
      select: async () => marked,
    };
    return chain;
  },
};
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ ok: true, staff: { userId: "a1", role: "admin" }, supabase }),
  requireListingEditor: vi.fn(),
}));
const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("@/lib/observability/logger", () => ({ logger }));
vi.mock("@/lib/seo/indexnow", () => ({ pingIndexNow: vi.fn() }));
vi.mock("@/lib/auth/access-sync", () => ({ syncAccessBans: async () => true }));
vi.mock("@/lib/auth/staff-email", () => ({
  normalizeStaffEmail: (value: string) => value.trim().toLowerCase(),
  staffEmailHash: (email: string) => `hash(${email})`,
}));

const updateUserById = vi.fn(async () => ({ error: null as unknown }));
const rpc = vi.fn(async () => ({ error: null as unknown }));
const schema = vi.fn(() => ({ rpc }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ auth: { admin: { updateUserById } }, schema }),
}));

const { issueTemporaryPassword } = await import("./actions");

const USER = "b0000000-0000-4000-8000-000000000001";
function form() {
  const data = new FormData();
  data.set("userId", USER);
  return data;
}

beforeEach(() => {
  marked = { data: [{ email: "Agency@Example.com" }], error: null };
  updateUserById.mockClear();
  rpc.mockReset();
  rpc.mockResolvedValue({ error: null });
  schema.mockClear();
  logger.error.mockClear();
});

describe("issueTemporaryPassword", () => {
  it("clears the sign in lock of the login's email after setting the password", async () => {
    const result = await issueTemporaryPassword(null, form());
    expect(result.ok).toBe(true);
    expect(updateUserById).toHaveBeenCalledTimes(1);
    expect(schema).toHaveBeenCalledWith("api");
    expect(rpc).toHaveBeenCalledWith("clear_staff_sign_in_lock", {
      p_email_hash: "hash(agency@example.com)",
    });
    // Only once the password is set.
    expect(updateUserById.mock.invocationCallOrder[0]).toBeLessThan(
      rpc.mock.invocationCallOrder[0]!,
    );
  });

  it("clears nothing when setting the password fails", async () => {
    updateUserById.mockResolvedValueOnce({ error: { code: "unexpected_failure" } });
    await expect(issueTemporaryPassword(null, form())).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("still shows the password once when the unlock fails, and logs it", async () => {
    rpc.mockResolvedValue({ error: { code: "XX000", message: "down" } });
    const result = await issueTemporaryPassword(null, form());
    expect(result.ok).toBe(true);
    expect(logger.error).toHaveBeenCalledWith(
      "issueTemporaryPassword: clearing the sign in lock failed",
      { code: "XX000" },
    );
  });

  it("clears nothing for an unknown login", async () => {
    marked = { data: [], error: null };
    const result = await issueTemporaryPassword(null, form());
    expect(result).toEqual({ ok: false, code: "not_found" });
    expect(updateUserById).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});
