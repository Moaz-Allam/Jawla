import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0023 AC-4 to AC-6 and its review: "Forgot password?" answers the same for every email and
// sends a link only to a staff login with access; the reset sets the password, ends the sessions
// (one retry, then an alert), clears the sign in lock, and tells the login.

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const afterTasks: Promise<unknown>[] = [];
vi.mock("next/server", () => ({
  after: (task: () => Promise<unknown>) => afterTasks.push(task()),
}));
vi.mock("@/lib/bookings/client-address", () => ({
  rawClientAddress: () => "198.51.100.1",
  addressKey: (raw: string) => raw,
  clientHash: (raw: string) => `h(${raw})`,
}));
vi.mock("./staff-email", () => ({
  normalizeStaffEmail: (value: unknown) =>
    typeof value === "string" && value.includes("@") ? value.trim().toLowerCase() : null,
  staffEmailHash: (email: string) => `e(${email})`,
  sleepUntil: async () => {},
}));
let botCheck = true;
vi.mock("@/lib/bookings/turnstile", () => ({
  STAFF_PASSWORD_RESET_ACTION: "staff_password_reset",
  STAFF_PASSWORD_SET_ACTION: "staff_password_set",
  verifyTurnstile: vi.fn(async () => botCheck),
}));
// The fixed window counters, in memory.
const counts = new Map<string, number>();
vi.mock("@/lib/bookings/rate-limit", () => ({
  consumeRateLimit: vi.fn(async (_: unknown, key: string, limit: { attempts: number }) => {
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return next <= limit.attempts ? { ok: true } : { ok: false, retryAfterSeconds: 600 };
  }),
  retryMinutes: (seconds: number) => Math.max(1, Math.ceil(seconds / 60)),
}));

let staffRow: Record<string, unknown> | null = null;
const rpc = vi.fn();
const updateUserById = vi.fn(async () => ({ error: null }));
const generateLink = vi.fn(async () => ({
  data: { properties: { hashed_token: "abc123" } },
  error: null,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: staffRow, error: null }),
      };
      return query;
    },
    schema: () => ({ rpc }),
    auth: { admin: { updateUserById, generateLink } },
  }),
}));
let verified: { data: { user: { id: string; email: string } | null }; error: unknown } = {
  data: { user: { id: "s1", email: "Staff@Example.com" } },
  error: null,
};
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({ auth: { verifyOtp: async () => verified } }),
}));
const sendStaffEmail = vi.fn(async () => true);
const notifySecurityChange = vi.fn();
vi.mock("./staff-mail", () => ({ sendStaffEmail, notifySecurityChange }));
vi.mock("@/lib/email", () => ({ staffResetEmail: () => ({ subject: "s", html: "h", text: "t" }) }));
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
vi.mock("@/lib/site", () => ({
  appOrigin: () => "https://leal.world",
  localePath: (locale: string, path: string) => (locale === "ar" ? `/ar${path}` : path),
}));

const { requestStaffReset, resetStaffPassword } = await import("./reset-actions");

const PASSWORD = "a-new-long-passphrase";
const TOKEN = "0123456789abcdef0123456789abcdef";

beforeEach(() => {
  botCheck = true;
  counts.clear();
  afterTasks.length = 0;
  staffRow = { user_id: "s1", role: "agency", disabled_at: null, agency: { disabled_at: null } };
  verified = { data: { user: { id: "s1", email: "Staff@Example.com" } }, error: null };
  for (const mock of [rpc, updateUserById, sendStaffEmail, notifySecurityChange, raiseAlert]) {
    mock.mockClear();
  }
  rpc.mockImplementation(async () => ({ data: null, error: null }));
});

describe("requestStaffReset", () => {
  it("limits requests per email (3 an hour), whatever the address", async () => {
    for (let i = 0; i < 3; i++) {
      await expect(
        requestStaffReset({ email: "staff@example.com", turnstileToken: "t", locale: "en" }),
      ).resolves.toEqual({ ok: true });
    }
    await expect(
      requestStaffReset({ email: "staff@example.com", turnstileToken: "t", locale: "en" }),
    ).resolves.toMatchObject({ ok: false, code: "rate_limited" });
  });

  it("sends the link from the reset link budget", async () => {
    await requestStaffReset({ email: "staff@example.com", turnstileToken: "t", locale: "en" });
    await Promise.all(afterTasks);
    expect(sendStaffEmail).toHaveBeenCalledWith(expect.anything(), expect.anything(), "resetLinks");
  });

  it("refuses a failed security check", async () => {
    botCheck = false;
    await expect(
      requestStaffReset({ email: "staff@example.com", turnstileToken: "t", locale: "en" }),
    ).resolves.toEqual({ ok: false, code: "bot_check_failed" });
  });

  it("answers the same, and sends the link only to a staff login with access", async () => {
    for (const row of [
      staffRow,
      null,
      { user_id: "s1", role: "admin", disabled_at: "x", agency: null },
    ]) {
      staffRow = row;
      sendStaffEmail.mockClear();
      afterTasks.length = 0;
      await expect(
        requestStaffReset({ email: "staff@example.com", turnstileToken: "t", locale: "ar" }),
      ).resolves.toEqual({ ok: true });
      await Promise.all(afterTasks);
      expect(sendStaffEmail).toHaveBeenCalledTimes(row && row.disabled_at === null ? 1 : 0);
    }
  });
});

describe("resetStaffPassword", () => {
  const reset = () =>
    resetStaffPassword({
      token: TOKEN,
      password: PASSWORD,
      confirm: PASSWORD,
      turnstileToken: "t",
      locale: "ar",
    });

  it("refuses a failed security check before the token is checked", async () => {
    botCheck = false;
    await expect(reset()).resolves.toEqual({ ok: false, code: "bot_check_failed" });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("refuses a disabled login and a login of a disabled agency", async () => {
    for (const row of [
      { user_id: "s1", role: "agency", disabled_at: "x", agency: { disabled_at: null } },
      { user_id: "s1", role: "agency", disabled_at: null, agency: { disabled_at: "x" } },
    ]) {
      staffRow = row;
      await expect(reset()).resolves.toEqual({ ok: false, code: "expired" });
    }
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("limits tries per address", async () => {
    verified = { data: { user: null }, error: { code: "otp_expired" } };
    for (let i = 0; i < 10; i++) await reset();
    await expect(reset()).resolves.toEqual({ ok: false, code: "rate_limited", minutes: 10 });
  });

  it("refuses a short password, a mismatch, and a malformed token before any call", async () => {
    await expect(
      resetStaffPassword({ token: TOKEN, password: "short", confirm: "short" }),
    ).resolves.toEqual({ ok: false, code: "weak_password" });
    await expect(
      resetStaffPassword({ token: TOKEN, password: PASSWORD, confirm: `${PASSWORD}x` }),
    ).resolves.toEqual({ ok: false, code: "mismatch" });
    await expect(
      resetStaffPassword({ token: "not a token", password: PASSWORD, confirm: PASSWORD }),
    ).resolves.toEqual({ ok: false, code: "expired" });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("refuses a spent link and a login without access", async () => {
    verified = { data: { user: null }, error: { code: "otp_expired" } };
    await expect(reset()).resolves.toEqual({ ok: false, code: "expired" });
    verified = { data: { user: { id: "s1", email: "s@e.com" } }, error: null };
    staffRow = null;
    await expect(reset()).resolves.toEqual({ ok: false, code: "expired" });
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it("sets the password, ends the sessions, clears the lock, and tells the login", async () => {
    await expect(reset()).resolves.toEqual({ ok: true });
    expect(updateUserById).toHaveBeenCalledWith("s1", { password: PASSWORD });
    expect(rpc).toHaveBeenCalledWith("record_password_reset", { p_user_id: "s1" });
    expect(rpc).toHaveBeenCalledWith("clear_staff_sign_in_lock", {
      p_email_hash: "e(staff@example.com)",
    });
    expect(notifySecurityChange).toHaveBeenCalledWith({
      email: "staff@example.com",
      userId: "s1",
      change: "password_reset",
      locale: "ar",
    });
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("tries ending the sessions twice, then raises an alert", async () => {
    rpc.mockImplementation(async (name: string) =>
      name === "record_password_reset"
        ? { data: null, error: { code: "57014" } }
        : { data: 0, error: null },
    );
    await expect(reset()).resolves.toEqual({ ok: true });
    expect(rpc.mock.calls.filter(([name]) => name === "record_password_reset")).toHaveLength(2);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Staff password reset: sessions not ended, audit entry missing",
      expect.objectContaining({ userId: "s1" }),
      "error",
    );
  });
});
