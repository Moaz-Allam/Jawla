import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0016 AC-5 to AC-9: what a tourist account remembers (validated on every read, since the user
// can edit `user_metadata`), the currency kept on the account, and the Settings actions, each with
// the tourist's own session only and nothing personal in reports.

// Spec 0029: the provider side of "Delete account" has its own tests (saved-cards.test.ts).
vi.mock("./saved-cards", () => ({
  cardsAtProvider: async () => null,
  forgetCardsAtProvider: async () => undefined,
}));
vi.mock("server-only", () => ({}));

const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));

const redirect = vi.fn<(path: string) => never>((path: string) => {
  throw new Error(`NEXT_REDIRECT ${path}`);
});
vi.mock("next/navigation", () => ({ redirect }));

let cookieNames: string[] = [];
const deletedCookies: string[] = [];
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => cookieNames.map((name) => ({ name, value: "x" })),
    delete: (name: string) => deletedCookies.push(name),
  }),
}));

let claims: Record<string, unknown> | null = null;
const updateUser = vi.fn<(input: { data: Record<string, unknown> }) => Promise<{ error: unknown }>>(
  async () => ({ error: null }),
);
const signOut = vi.fn<(options: { scope: string }) => Promise<{ error: unknown }>>(async () => ({
  error: null,
}));
const rpc = vi.fn<(name: string) => Promise<{ data: boolean | null; error: unknown }>>(
  async () => ({ data: true, error: null }),
);
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: claims ? { claims } : null }), updateUser, signOut },
    schema: () => ({ rpc }),
  }),
}));

const { accountLocaleOf, saveCurrencyOnAccount, savedCurrencyOf } = await import("./account");
const { deleteMyAccount, saveEmailLanguage, signOutEverywhere } = await import("./account-actions");

const TOURIST = {
  sub: "u1",
  email: "tourist.one@example.com",
  app_metadata: { account: "tourist" },
};

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  claims = null;
  cookieNames = [];
  deletedCookies.length = 0;
  for (const mock of [raiseAlert, redirect, updateUser, signOut, rpc]) mock.mockClear();
  updateUser.mockResolvedValue({ error: null });
  signOut.mockResolvedValue({ error: null });
  rpc.mockResolvedValue({ data: true, error: null });
});

describe("saved values", () => {
  it("reads only a configured currency or EGP", () => {
    expect(savedCurrencyOf({ currency: "JPY" })).toBe("JPY");
    expect(savedCurrencyOf({ currency: "EGP" })).toBe("EGP");
    for (const meta of [{ currency: "XYZ" }, { currency: 3 }, {}, null, "JPY"]) {
      expect(savedCurrencyOf(meta)).toBeNull();
    }
  });

  it("reads only English or Arabic", () => {
    expect(accountLocaleOf({ locale: "ar" })).toBe("ar");
    expect(accountLocaleOf({ locale: "en" })).toBe("en");
    for (const meta of [{ locale: "fr" }, {}, undefined]) expect(accountLocaleOf(meta)).toBeNull();
  });
});

describe("saveCurrencyOnAccount (AC-7)", () => {
  it("keeps a tourist's choice on their account", async () => {
    claims = TOURIST;
    await saveCurrencyOnAccount("KRW");
    expect(updateUser).toHaveBeenCalledWith({ data: { currency: "KRW" } });
  });

  it("does nothing for a visitor or a staff session", async () => {
    await saveCurrencyOnAccount("USD");
    claims = { sub: "s1", app_metadata: {}, amr: [{ method: "password" }] };
    await saveCurrencyOnAccount("USD");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("never throws: a failure is a warning without personal data", async () => {
    claims = TOURIST;
    updateUser.mockResolvedValueOnce({ error: { code: "unexpected_failure" } });
    await expect(saveCurrencyOnAccount("USD")).resolves.toBeUndefined();
    updateUser.mockRejectedValueOnce(new Error("network"));
    await expect(saveCurrencyOnAccount("USD")).resolves.toBeUndefined();
    expect(raiseAlert).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(raiseAlert.mock.calls)).not.toContain("example.com");
  });
});

describe("saveEmailLanguage (AC-5)", () => {
  it("stores English or Arabic on the tourist's own account", async () => {
    claims = TOURIST;
    expect(await saveEmailLanguage(null, form({ emailLocale: "ar", locale: "en" }))).toEqual({
      ok: true,
    });
    expect(updateUser).toHaveBeenCalledWith({ data: { locale: "ar" } });
  });

  it("refuses any other value without writing", async () => {
    claims = TOURIST;
    expect(await saveEmailLanguage(null, form({ emailLocale: "fr" }))).toEqual({
      ok: false,
      code: "invalid",
    });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("answers unavailable when Supabase refuses", async () => {
    claims = TOURIST;
    updateUser.mockResolvedValueOnce({ error: { code: "unexpected_failure" } });
    expect(await saveEmailLanguage(null, form({ emailLocale: "en" }))).toEqual({
      ok: false,
      code: "unavailable",
    });
  });

  it("sends anyone but a tourist to sign in, back to Settings", async () => {
    await expect(
      saveEmailLanguage(null, form({ emailLocale: "en", locale: "ar" })),
    ).rejects.toThrow("NEXT_REDIRECT /ar/sign-in?next=%2Far%2Faccount");
    claims = { sub: "s1", app_metadata: {}, amr: [{ method: "password" }] };
    await expect(saveEmailLanguage(null, form({ emailLocale: "en" }))).rejects.toThrow(
      "NEXT_REDIRECT /sign-in?next=%2Faccount",
    );
    expect(updateUser).not.toHaveBeenCalled();
  });
});

describe("signOutEverywhere (AC-8)", () => {
  it("signs out every session of the account, then shows the notice on sign in", async () => {
    claims = TOURIST;
    await expect(signOutEverywhere(null, form({ locale: "ar" }))).rejects.toThrow(
      "NEXT_REDIRECT /ar/sign-in?notice=signed_out_everywhere",
    );
    expect(signOut).toHaveBeenCalledWith({ scope: "global" });
  });

  it("answers unavailable when Supabase refuses, and stays", async () => {
    claims = TOURIST;
    signOut.mockResolvedValueOnce({ error: { code: "unexpected_failure" } });
    expect(await signOutEverywhere(null, form({ locale: "en" }))).toEqual({
      ok: false,
      code: "unavailable",
    });
  });

  it("never runs for a staff session", async () => {
    claims = { sub: "s1", app_metadata: {}, amr: [{ method: "password" }] };
    await expect(signOutEverywhere(null, form({ locale: "en" }))).rejects.toThrow(
      "NEXT_REDIRECT /sign-in",
    );
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("deleteMyAccount (AC-9)", () => {
  it("deletes through the database function, clears this browser, and says so", async () => {
    claims = TOURIST;
    await expect(deleteMyAccount(null, form({ locale: "en" }))).rejects.toThrow(
      "NEXT_REDIRECT /sign-in?notice=account_deleted",
    );
    expect(rpc).toHaveBeenCalledWith("delete_my_account");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(raiseAlert).not.toHaveBeenCalled();
    expect(deletedCookies).toEqual([]);
  });

  it("sends a tourist the database no longer counts (banned, say) to sign in, without an alert", async () => {
    claims = TOURIST;
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    await expect(deleteMyAccount(null, form({ locale: "ar" }))).rejects.toThrow(
      "NEXT_REDIRECT /ar/sign-in",
    );
    expect(signOut).not.toHaveBeenCalled();
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("keeps the account while its custom trip is being paid, without an alert (spec 0033)", async () => {
    claims = TOURIST;
    rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "payment_open" } });
    expect(await deleteMyAccount(null, form({ locale: "en" }))).toEqual({
      ok: false,
      code: "payment_open",
    });
    expect(signOut).not.toHaveBeenCalled();
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("keeps the session and answers unavailable on any other failure", async () => {
    claims = TOURIST;
    rpc.mockResolvedValueOnce({ data: null, error: { code: "57014" } });
    expect(await deleteMyAccount(null, form({ locale: "en" }))).toEqual({
      ok: false,
      code: "unavailable",
    });
    expect(signOut).not.toHaveBeenCalled();
    expect(raiseAlert).toHaveBeenCalledWith(
      "Tourist account action failed",
      { stage: "delete_account", error: "57014" },
      "error",
    );
  });

  it("warns when Supabase Auth's log of the account stayed", async () => {
    claims = TOURIST;
    rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(deleteMyAccount(null, form({ locale: "en" }))).rejects.toThrow("account_deleted");
    expect(raiseAlert).toHaveBeenCalledWith(
      "A deleted tourist account's Supabase Auth log entries stayed",
      {},
      "warning",
    );
  });

  it("removes this browser's auth cookies itself when the local sign out fails", async () => {
    claims = TOURIST;
    signOut.mockResolvedValueOnce({ error: { status: 502 } });
    cookieNames = [
      "sb-ref-auth-token.0",
      "sb-ref-auth-token.1",
      "sb-ref-auth-token-code-verifier",
      "leal_currency",
    ];
    await expect(deleteMyAccount(null, form({ locale: "en" }))).rejects.toThrow("account_deleted");
    expect(deletedCookies).toEqual([
      "sb-ref-auth-token.0",
      "sb-ref-auth-token.1",
      "sb-ref-auth-token-code-verifier",
    ]);
  });

  it("never runs for a visitor", async () => {
    await expect(deleteMyAccount(null, form({ locale: "en" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc).not.toHaveBeenCalled();
  });
});
