import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0012 security review M1: a staff password change also hands Supabase Auth the current
// password, so the project's "Require current password" setting can refuse a password set from a
// session made with an emailed code. Our own check (verifyPassword) still runs first.

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));

type AuthAnswer = { error: { code?: string; status?: number } | null };
let updateAnswer: AuthAnswer = { error: null };
const updateUser = vi.fn<(input: Record<string, unknown>) => Promise<AuthAnswer>>(
  async () => updateAnswer,
);
vi.mock("./session", () => ({
  requireStaff: async () => ({
    ok: true,
    supabase: { auth: { updateUser } },
    staff: { userId: "s1", email: "staff@example.com", mustChangePassword: true },
  }),
}));
const verifyPassword = vi.fn<(email: string, password: string) => Promise<string>>(
  async () => "ok",
);
vi.mock("@/lib/supabase/verify-password", () => ({ verifyPassword }));
const markUpdate = vi.fn<(values: Record<string, unknown>) => unknown>();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      update: (values: Record<string, unknown>) => (
        markUpdate(values),
        { eq: async () => ({ error: null }) }
      ),
    }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const notifySecurityChange = vi.fn();
vi.mock("./staff-mail", () => ({ notifySecurityChange }));

const { changeOwnPassword } = await import("./actions");

const CURRENT = "current-passphrase-1";
const NEXT = "a-brand-new-passphrase-2";

function form(currentPassword: string, newPassword: string): FormData {
  const data = new FormData();
  data.set("currentPassword", currentPassword);
  data.set("newPassword", newPassword);
  return data;
}

beforeEach(() => {
  updateAnswer = { error: null };
  for (const mock of [updateUser, verifyPassword, markUpdate]) mock.mockClear();
  verifyPassword.mockImplementation(async () => "ok");
});

describe("changeOwnPassword", () => {
  it("sends the current password with the new one, then clears the mark", async () => {
    await expect(changeOwnPassword(null, form(CURRENT, NEXT))).resolves.toEqual({
      ok: true,
      data: { wasForced: true },
    });
    expect(verifyPassword).toHaveBeenCalledWith("staff@example.com", CURRENT);
    expect(updateUser).toHaveBeenCalledWith({ password: NEXT, current_password: CURRENT });
    expect(markUpdate).toHaveBeenCalledWith({ must_change_password: false });
  });

  it.each(["current_password_invalid", "current_password_required"])(
    "maps Supabase Auth's %s to the wrong current password message",
    async (code) => {
      updateAnswer = { error: { code } };
      await expect(changeOwnPassword(null, form(CURRENT, NEXT))).resolves.toEqual({
        ok: false,
        code: "wrong_current_password",
      });
      expect(markUpdate).not.toHaveBeenCalled();
    },
  );

  it("never reaches Supabase Auth when our own check refuses the current password", async () => {
    verifyPassword.mockImplementation(async () => "wrong");
    await expect(changeOwnPassword(null, form(CURRENT, NEXT))).resolves.toEqual({
      ok: false,
      code: "wrong_current_password",
    });
    expect(updateUser).not.toHaveBeenCalled();
  });
});
