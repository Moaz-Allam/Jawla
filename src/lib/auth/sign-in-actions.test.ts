import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0023 AC-2, AC-3 and its review: staff sign in checks Turnstile first, counts wrong passwords
// per email from one address (and per email across addresses), refuses the right password while the
// email is paused there, and sends at most the one "sign in paused" email.

vi.mock("server-only", () => ({}));

let address = "198.51.100.1";
let deviceCookie: string | undefined;
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "test" }),
  cookies: async () => ({
    get: () => (deviceCookie ? { value: deviceCookie } : undefined),
    set: vi.fn(),
  }),
}));
const afterTasks: Promise<unknown>[] = [];
vi.mock("next/server", () => ({
  after: (task: () => Promise<unknown>) => afterTasks.push(task()),
}));
vi.mock("@/lib/bookings/client-address", () => ({
  rawClientAddress: () => address,
  addressKey: (raw: string) => raw,
  clientHash: (raw: string) => `h(${raw})`,
}));
vi.mock("./staff-email", () => ({
  normalizeStaffEmail: (value: unknown) =>
    typeof value === "string" && value.includes("@") ? value.trim().toLowerCase() : null,
  staffEmailHash: (email: string) => `e(${email})`,
  deviceCookieName: () => "leal-device",
  DEVICE_COOKIE_MAX_AGE: 1,
}));

let botCheck = true;
vi.mock("@/lib/bookings/turnstile", () => ({
  STAFF_SIGN_IN_ACTION: "staff_sign_in",
  verifyTurnstile: vi.fn(async () => botCheck),
}));

// The fixed window counters, in memory: `consume` counts, `retryAfter` only reads.
const counts = new Map<string, number>();
vi.mock("@/lib/bookings/rate-limit", () => ({
  consumeRateLimit: vi.fn(async (_: unknown, key: string, limit: { attempts: number }) => {
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return next <= limit.attempts ? { ok: true } : { ok: false, retryAfterSeconds: 600 };
  }),
  rateLimitRetryAfter: vi.fn(async (_: unknown, key: string, limit: { attempts: number }) =>
    (counts.get(key) ?? 0) < limit.attempts ? { ok: true } : { ok: false, retryAfterSeconds: 600 },
  ),
  retryMinutes: (seconds: number) => Math.max(1, Math.ceil(seconds / 60)),
}));

const signInWithPassword = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { signInWithPassword },
    schema: () => ({ rpc: async () => ({ data: false, error: null }) }),
  }),
}));
let staffRow: Record<string, unknown> | null = null;
let knownDevice = false;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: () => ({ rpc: async () => ({ data: knownDevice, error: null }) }),
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: staffRow, error: null }),
      };
      return query;
    },
  }),
}));
const sendStaffEmail = vi.fn(async () => true);
vi.mock("./staff-mail", () => ({ sendStaffEmail }));
vi.mock("@/lib/email", () => ({
  staffLockedEmail: () => ({ subject: "s", html: "h", text: "t" }),
  staffNewDeviceEmail: () => ({ subject: "s", html: "h", text: "t" }),
}));
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert: vi.fn() }));
vi.mock("@/lib/site", () => ({
  appOrigin: () => "https://leal.world",
  isDeployment: () => false,
  localePath: (locale: string, path: string) => (locale === "ar" ? `/ar${path}` : path),
}));

const { signInStaff } = await import("./sign-in-actions");

const EMAIL = "staff@example.com";
const RIGHT = "the-right-passphrase";

function attempt(password: string) {
  return signInStaff({ email: EMAIL, password, turnstileToken: "token", locale: "en" });
}

beforeEach(() => {
  address = "198.51.100.1";
  deviceCookie = undefined;
  knownDevice = false;
  botCheck = true;
  counts.clear();
  afterTasks.length = 0;
  staffRow = { user_id: "s1", role: "agency", disabled_at: null, agency: { disabled_at: null } };
  sendStaffEmail.mockClear();
  signInWithPassword.mockReset();
  signInWithPassword.mockImplementation(async ({ password }: { password: string }) =>
    password === RIGHT
      ? { data: { user: { email: EMAIL } }, error: null }
      : { data: { user: null }, error: { code: "invalid_credentials", status: 400 } },
  );
});

describe("signInStaff", () => {
  it("refuses a failed security check before anything else", async () => {
    botCheck = false;
    await expect(attempt(RIGHT)).resolves.toEqual({ ok: false, code: "bot_check_failed" });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(counts.size).toBe(0);
  });

  it("signs in with the right password", async () => {
    await expect(attempt(RIGHT)).resolves.toEqual({ ok: true });
  });

  it("pauses the email from that address after 5 wrong passwords, and emails once", async () => {
    for (let i = 1; i <= 4; i++) {
      await expect(attempt(`wrong-${i}`)).resolves.toEqual({
        ok: false,
        code: "invalid_credentials",
      });
    }
    await expect(attempt("wrong-5")).resolves.toEqual({ ok: false, code: "locked", minutes: 10 });
    await Promise.all(afterTasks);
    expect(sendStaffEmail).toHaveBeenCalledTimes(1);

    // The right password from that address is refused without asking Supabase Auth.
    signInWithPassword.mockClear();
    await expect(attempt(RIGHT)).resolves.toEqual({ ok: false, code: "locked", minutes: 10 });
    expect(signInWithPassword).not.toHaveBeenCalled();

    // From another address it works: a stranger cannot lock the staff member out.
    address = "203.0.113.9";
    await expect(attempt(RIGHT)).resolves.toEqual({ ok: true });
  });

  it("sends the paused email at most once a day", async () => {
    for (let i = 1; i <= 5; i++) await attempt(`wrong-${i}`);
    address = "203.0.113.9";
    for (let i = 1; i <= 5; i++) await attempt(`wrong-${i}`);
    await Promise.all(afterTasks);
    expect(sendStaffEmail).toHaveBeenCalledTimes(1);
  });

  it("sends no paused email for a login without access", async () => {
    staffRow = { user_id: "s1", role: "agency", disabled_at: null, agency: { disabled_at: "x" } };
    for (let i = 1; i <= 5; i++) await attempt(`wrong-${i}`);
    await Promise.all(afterTasks);
    expect(sendStaffEmail).not.toHaveBeenCalled();
  });

  it("pauses the email everywhere after 50 wrong passwords across addresses", async () => {
    for (let i = 0; i < 50; i++) {
      address = `192.0.2.${i}`;
      await attempt(`wrong-${i}`);
    }
    address = "203.0.113.200";
    await expect(attempt(RIGHT)).resolves.toMatchObject({ ok: false, code: "locked" });
  });

  it("lets a browser the login used before past the lock across addresses, not its own", async () => {
    for (let i = 0; i < 50; i++) {
      address = `192.0.2.${i}`;
      await attempt(`wrong-${i}`);
    }
    address = "203.0.113.200";
    deviceCookie = "a".repeat(32);
    knownDevice = true;
    await expect(attempt(RIGHT)).resolves.toEqual({ ok: true });
    // An unknown device id in the cookie gets no pass.
    knownDevice = false;
    await expect(attempt(RIGHT)).resolves.toMatchObject({ ok: false, code: "locked" });
  });

  it("limits sign ins per address", async () => {
    for (let i = 0; i < 30; i++) {
      await signInStaff({
        email: `other-${i}@example.com`,
        password: RIGHT,
        turnstileToken: "t",
        locale: "en",
      });
    }
    await expect(attempt(RIGHT)).resolves.toMatchObject({ ok: false, code: "rate_limited" });
  });
});
