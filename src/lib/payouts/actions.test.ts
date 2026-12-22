import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0028: nothing is written before the password check passes, the write names the signed in
// login (never one from the form), and a replaced number tells both the login and the team.

const MOBILE = "01000000000";
let guard: unknown;
let password: "correct" | "wrong" | "rate_limited";
let saved: { data: unknown; error: unknown };
const rpc = vi.fn(async () => saved);
const verify = vi.fn(async () => password);
const tellLogin = vi.fn();
const tellTeam = vi.fn();
const need = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireStaff: async (input: unknown) => {
    need(input);
    return guard;
  },
}));
vi.mock("@/lib/auth/staff-mail", () => ({ notifySecurityChange: tellLogin }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ schema: () => ({ rpc }) }) }));
vi.mock("@/lib/supabase/verify-password", () => ({ verifyPassword: verify }));
vi.mock("./notify", () => ({ notifyPayoutChanged: tellTeam }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { savePayoutDetails } = await import("./actions");

function form(change: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    method: "vodafone_cash",
    accountName: "Sample Agency",
    account: MOBILE,
    accountAgain: MOBILE,
    currentPassword: "a sample passphrase",
    locale: "ar",
    ...change,
  })) {
    data.set(key, value);
  }
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  guard = {
    ok: true,
    staff: { userId: "u1", email: "one@test.local", agency: { id: "a1", name: "Sample Agency" } },
  };
  password = "correct";
  saved = { data: "created", error: null };
});

describe("savePayoutDetails", () => {
  it("saves for the signed in login after its password", async () => {
    const result = await savePayoutDetails(null, form({ userId: "someone-else" }));
    expect(result).toEqual({ ok: true, data: { outcome: "created" } });
    expect(need).toHaveBeenCalledWith({ role: "agency" });
    expect(verify).toHaveBeenCalledWith("one@test.local", "a sample passphrase");
    expect(rpc).toHaveBeenCalledWith("save_agency_payout_details", {
      p_user_id: "u1",
      p_method: "vodafone_cash",
      p_provider: "",
      p_account_name: "Sample Agency",
      p_account: MOBILE,
    });
    expect(tellLogin).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", change: "payout_details", locale: "ar" }),
    );
    expect(tellTeam).not.toHaveBeenCalled();
  });

  it("tells the team when earlier details were replaced, without the number", async () => {
    saved = { data: "changed", error: null };
    await savePayoutDetails(null, form());
    expect(tellTeam).toHaveBeenCalledWith({ agencyId: "a1", agencyName: "Sample Agency" });
  });

  it("tells nobody when nothing changed", async () => {
    saved = { data: "unchanged", error: null };
    expect(await savePayoutDetails(null, form())).toEqual({
      ok: true,
      data: { outcome: "unchanged" },
    });
    expect(tellLogin).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong", "wrong_current_password"],
    ["rate_limited", "rate_limited"],
  ] as const)("writes nothing when the password is %s", async (answer, code) => {
    password = answer;
    expect(await savePayoutDetails(null, form())).toEqual({ ok: false, code });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("never asks Supabase Auth about a missing password or a wrong number", async () => {
    expect(await savePayoutDetails(null, form({ currentPassword: "" }))).toEqual({
      ok: false,
      code: "wrong_current_password",
    });
    expect(await savePayoutDetails(null, form({ account: "123" }))).toEqual({
      ok: false,
      code: "invalid_payout_account",
    });
    expect(verify).not.toHaveBeenCalled();
  });

  it("stops at the session check", async () => {
    guard = { ok: false, code: "forbidden" };
    expect(await savePayoutDetails(null, form())).toEqual({ ok: false, code: "forbidden" });
    expect(verify).not.toHaveBeenCalled();
  });

  it("passes the database's refusal on and throws on anything unexpected", async () => {
    saved = { data: null, error: { code: "P0001", message: "invalid_payout_account" } };
    expect(await savePayoutDetails(null, form())).toEqual({
      ok: false,
      code: "invalid_payout_account",
    });
    saved = { data: null, error: { code: "08006", message: "gone" } };
    await expect(savePayoutDetails(null, form())).rejects.toThrow("08006");
  });
});
