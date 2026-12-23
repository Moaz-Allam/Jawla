import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";

// Spec 0029 part B: password sign in answers the same way, after the same time, whatever was wrong, and
// locks; adding, changing, and removing a password needs a code typed minutes ago. Nothing reported
// carries the email or the password.

vi.mock("server-only", () => ({}));
const verifyTurnstile = vi.fn<(input: { action?: string }) => Promise<boolean>>(async () => true);
vi.mock("@/lib/bookings/turnstile", () => ({
  verifyTurnstile,
  TOURIST_PASSWORD_SIGN_IN_ACTION: "tourist_password_sign_in",
}));
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
}));
const redirect = vi.fn((path: string) => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${path}` });
});
vi.mock("next/navigation", () => ({ redirect }));
const setCurrencyCookie = vi.fn(async () => undefined);
vi.mock("@/lib/fx/cookie", () => ({ setCurrencyCookie }));
const clearAuthCookies = vi.fn(async () => undefined);
vi.mock("./auth-cookies", () => ({ clearAuthCookies }));
vi.mock("./send-code", () => ({ touristEmailHash: (email: string) => `hash(${email.length})` }));

// Fixed window counters, like the database's.
const counts = new Map<string, number>();
let isTourist = true;
let recordErrors = 0;
const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
  const key = String(args.p_key);
  if (name === "consume_rate_limit") {
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return { data: next > Number(args.p_max) ? 600 : 0, error: null };
  }
  if (name === "rate_limit_retry_after") {
    return { data: (counts.get(key) ?? 0) >= Number(args.p_max) ? 600 : 0, error: null };
  }
  if (name === "is_tourist_email") return { data: isTourist, error: null };
  if (name === "record_tourist_password" && recordErrors-- > 0) {
    return { data: null, error: { code: "57014" } };
  }
  return { data: null, error: null };
});
const updateUserById = vi.fn(async (): Promise<{ error: { code: string } | null }> => ({
  error: null,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: () => ({ rpc }),
    auth: { admin: { updateUserById } },
  }),
}));

const marked = { account: "tourist", password_set: true };
const session = { access_token: "a", refresh_token: "r" };
const signInWithPassword = vi.fn();
const endOther = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({ auth: { signInWithPassword, signOut: endOther } }),
}));

let claims: Record<string, unknown> | null = null;
let appMetadata: Record<string, unknown> = {};
let touristEmail: string | null = "tourist@example.com";
const setSession = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: claims ? { claims } : null }),
      getUser: async () => ({ data: { user: { id: "user-1", app_metadata: appMetadata } } }),
      setSession,
    },
    schema: () => ({ rpc: async () => ({ data: touristEmail, error: null }) }),
  }),
}));

const { signInTouristWithPassword, saveTouristPassword, removeTouristPassword } =
  await import("./password-actions");

const PASSWORD = "correct horse battery";
const attempt = { email: "Tourist@Example.com", password: PASSWORD, turnstileToken: "t" };
const wrong = { data: { session: null, user: null }, error: { code: "invalid_credentials" } };
const right = {
  data: { session, user: { app_metadata: marked, user_metadata: { currency: "USD" } } },
  error: null,
};

/** Runs an action whose failures wait for the fixed answer time. */
async function timed<T>(work: Promise<T>): Promise<{ result: T; ms: number }> {
  const from = Date.now();
  await vi.runAllTimersAsync();
  return { result: await work, ms: Date.now() - from };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  counts.clear();
  isTourist = true;
  recordErrors = 0;
  touristEmail = "tourist@example.com";
  signInWithPassword.mockResolvedValue(right);
  claims = {
    sub: "user-1",
    app_metadata: { account: "tourist" },
    amr: [{ method: "otp", timestamp: 1_800_000_000 - 60 }],
  };
  appMetadata = { account: "tourist" };
});

describe("signInTouristWithPassword (AC-B1, AC-B2)", () => {
  it("signs in with the session it checked and brings the saved currency", async () => {
    const { result } = await timed(signInTouristWithPassword(attempt));
    expect(result).toEqual({ ok: true });
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "tourist@example.com",
      password: PASSWORD,
    });
    expect(setSession).toHaveBeenCalledWith(session);
    expect(setCurrencyCookie).toHaveBeenCalledWith("USD");
    expect(verifyTurnstile).toHaveBeenCalledWith(
      expect.objectContaining({ action: "tourist_password_sign_in" }),
    );
  });

  it("gives a wrong password, an unknown or staff email, and an unmarked password one answer at one time", async () => {
    const answers = [];
    signInWithPassword.mockResolvedValueOnce(wrong);
    answers.push(await timed(signInTouristWithPassword(attempt)));

    isTourist = false;
    signInWithPassword.mockClear();
    answers.push(
      await timed(signInTouristWithPassword({ ...attempt, email: "staff@example.com" })),
    );
    // A staff or unknown email never reaches Supabase Auth: no way around the staff lock.
    expect(signInWithPassword).not.toHaveBeenCalled();

    isTourist = true;
    signInWithPassword.mockResolvedValueOnce({
      data: { session, user: { app_metadata: { account: "tourist" }, user_metadata: {} } },
      error: null,
    });
    answers.push(
      await timed(signInTouristWithPassword({ ...attempt, email: "other@example.com" })),
    );
    expect(endOther).toHaveBeenCalledWith({ scope: "local" });

    for (const answer of answers) {
      expect(answer.result).toEqual({ ok: false, code: "invalid_credentials" });
      expect(answer.ms).toBe(platform.touristPassword.signIn.failureAnswerMs);
    }
    expect(setSession).not.toHaveBeenCalled();
  });

  it("locks after 5 wrong passwords, then refuses even the right one without asking Supabase", async () => {
    signInWithPassword.mockResolvedValue(wrong);
    for (let i = 0; i < 4; i++) {
      expect((await timed(signInTouristWithPassword(attempt))).result).toEqual({
        ok: false,
        code: "invalid_credentials",
      });
    }
    expect((await timed(signInTouristWithPassword(attempt))).result).toEqual({
      ok: false,
      code: "locked",
      minutes: 10,
    });
    signInWithPassword.mockClear();
    signInWithPassword.mockResolvedValue(right);
    expect((await timed(signInTouristWithPassword(attempt))).result).toMatchObject({
      code: "locked",
    });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("stops at the bot check and the address limit, and never reports the email or password", async () => {
    verifyTurnstile.mockResolvedValueOnce(false);
    expect((await timed(signInTouristWithPassword(attempt))).result).toEqual({
      ok: false,
      code: "bot_check_failed",
    });
    expect(rpc).not.toHaveBeenCalled();

    signInWithPassword.mockRejectedValueOnce(new Error("network down"));
    expect((await timed(signInTouristWithPassword(attempt))).result).toEqual({
      ok: false,
      code: "unavailable",
    });
    for (let i = 0; i < platform.touristPassword.signIn.perAddress; i++) {
      await timed(signInTouristWithPassword(attempt));
    }
    expect((await timed(signInTouristWithPassword(attempt))).result).toMatchObject({
      code: "rate_limited",
    });
    const reported = JSON.stringify(raiseAlert.mock.calls);
    expect(reported).not.toMatch(/tourist@example\.com|correct horse/i);
  });
});

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ locale: "en", ...values })) data.set(key, value);
  return data;
}
const both = { newPassword: PASSWORD, confirmPassword: PASSWORD };

describe("saveTouristPassword (AC-B3, AC-B4, AC-B6)", () => {
  it("adds one with its mark in the same call, records it, and stays signed in here", async () => {
    expect(await saveTouristPassword(null, form(both))).toEqual({ ok: true, change: "added" });
    expect(updateUserById).toHaveBeenCalledWith("user-1", {
      password: PASSWORD,
      app_metadata: { password_set: true },
    });
    expect(rpc).toHaveBeenCalledWith("record_tourist_password", {
      p_user_id: "user-1",
      p_change: "added",
    });
    expect(setSession).toHaveBeenCalledWith(session);

    appMetadata = marked;
    expect(await saveTouristPassword(null, form(both))).toEqual({ ok: true, change: "changed" });
  });

  it("needs a code typed in the last minutes; a password sign in is not one", async () => {
    for (const amr of [
      [{ method: "otp", timestamp: 1_800_000_000 - 16 * 60 }],
      [{ method: "password", timestamp: 1_800_000_000 }],
    ]) {
      claims = { ...claims, amr };
      expect(await saveTouristPassword(null, form(both))).toEqual({
        ok: false,
        code: "code_needed",
      });
      expect(await removeTouristPassword(null, form({}))).toEqual({
        ok: false,
        code: "code_needed",
      });
    }
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("checks the password before touching the account, and limits changes", async () => {
    const save = (newPassword: string, confirmPassword = newPassword) =>
      saveTouristPassword(null, form({ newPassword, confirmPassword }));
    expect(await save("short")).toMatchObject({ code: "weak_password" });
    expect(await save("tourist@example.com")).toMatchObject({ code: "weak_password" });
    expect(await save(PASSWORD, `${PASSWORD}!`)).toMatchObject({ code: "mismatch" });
    expect(updateUserById).not.toHaveBeenCalled();
    updateUserById.mockResolvedValueOnce({ error: { code: "weak_password" } });
    expect(await save(PASSWORD)).toMatchObject({ code: "weak_password" });
    for (let i = 1; i < platform.touristPassword.change.attempts; i++) await save(PASSWORD);
    expect(await save(PASSWORD)).toEqual({ ok: false, code: "rate_limited", minutes: 10 });
  });

  it("sends staff, guests, and tourists the database refuses to sign in", async () => {
    for (const refused of [
      () => (claims = null),
      () => (claims = { sub: "staff", app_metadata: {} }),
      () => {
        claims = { sub: "user-1", app_metadata: { account: "tourist" }, amr: [] };
        touristEmail = null;
      },
    ]) {
      refused();
      await expect(saveTouristPassword(null, form(both))).rejects.toThrow("NEXT_REDIRECT");
    }
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("goes to sign in, saying it is saved, when only this browser's new session failed", async () => {
    signInWithPassword.mockResolvedValue(wrong);
    await expect(saveTouristPassword(null, form(both))).rejects.toThrow("NEXT_REDIRECT");
    expect(clearAuthCookies).toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith("/sign-in?notice=password_saved");
  });

  it("tries the audit entry twice, then alerts", async () => {
    recordErrors = 1;
    expect(await saveTouristPassword(null, form(both))).toMatchObject({ ok: true });
    expect(raiseAlert).not.toHaveBeenCalled();
    recordErrors = 2;
    expect(await saveTouristPassword(null, form(both))).toMatchObject({ ok: true });
    expect(raiseAlert).toHaveBeenCalledTimes(1);
  });
});

describe("removeTouristPassword (AC-B7)", () => {
  it("replaces it with a random one, drops the mark, and signs this browser out", async () => {
    appMetadata = marked;
    await expect(removeTouristPassword(null, form({ locale: "ar" }))).rejects.toThrow();
    const [, change] = updateUserById.mock.lastCall as unknown as [
      string,
      { password: string; app_metadata: unknown },
    ];
    expect(change.app_metadata).toEqual({ password_set: null });
    expect(change.password).toMatch(/^[\w-]{64}$/);
    expect(rpc).toHaveBeenCalledWith("record_tourist_password", {
      p_user_id: "user-1",
      p_change: "removed",
    });
    expect(clearAuthCookies).toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith("/ar/sign-in?notice=password_removed");
  });
});
