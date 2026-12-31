import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";

// Spec 0012 AC-2, AC-3, AC-5, AC-9, AC-12: the tourist sign in actions. Past Turnstile, the email's
// shape, and the limits, "Send code" answers the same thing at the same time for every email, and the
// send work runs only after the answer; nothing reported carries the email.

const verifyTurnstile = vi.fn<
  (input: { token: string; remoteIp: string; action?: string }) => Promise<boolean>
>(async () => true);
vi.mock("@/lib/bookings/turnstile", () => ({
  verifyTurnstile,
  TOURIST_SIGN_IN_ACTION: "tourist_sign_in",
}));

const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
}));

let pending: Array<() => Promise<void>> = [];
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    pending.push(task);
  },
}));

const redirect = vi.fn<(path: string) => never>(() => {
  throw new Error("NEXT_REDIRECT");
});
vi.mock("next/navigation", () => ({ redirect }));

const setCurrencyCookie = vi.fn<(currency: string) => Promise<void>>(async () => undefined);
vi.mock("@/lib/fx/cookie", () => ({ setCurrencyCookie }));

// `consume_rate_limit` answers from `limits` (by whole key, else by its first two parts);
// `rate_limit_retry_after` (the warning check, which counts nothing) answers from `pastWarn`.
const limits: Record<string, number> = {};
const pastWarn: Record<string, number> = {};
const rpc = vi.fn(async (name: string, args: { p_key: string }) => {
  if (name === "rate_limit_retry_after") return { data: pastWarn[args.p_key] ?? 0, error: null };
  const prefix = args.p_key.split(":").slice(0, 2).join(":");
  return { data: limits[args.p_key] ?? limits[prefix] ?? 0, error: null };
});

function consumed(): Array<{ p_key: string; p_max: number; p_window_seconds: number }> {
  return rpc.mock.calls
    .filter(([name]) => name === "consume_rate_limit")
    .map(([, args]) => args as { p_key: string; p_max: number; p_window_seconds: number });
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ schema: () => ({ rpc }) }),
}));

let claims: Record<string, unknown> | null = null;
const signOut = vi.fn<(options: { scope: string }) => Promise<{ error: null }>>(async () => ({
  error: null,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: claims ? { claims } : null }), signOut },
  }),
}));

const sendTouristCode = vi.fn<(email: string, locale: string) => Promise<string>>(
  async () => "sent",
);
vi.mock("./send-code", async () => {
  const real = await vi.importActual<typeof import("./send-code")>("./send-code");
  return { touristEmailHash: real.touristEmailHash, sendTouristCode };
});
vi.mock("server-only", () => ({}));

const { requestTouristCode, confirmTouristSession, applySavedTouristCurrency, signOutTourist } =
  await import("./actions");

const EMAIL = "Tourist.One@Example.com";
const request = { email: EMAIL, turnstileToken: "token", locale: "ar" };

async function timed<T>(run: () => Promise<T>): Promise<{ result: T; ms: number }> {
  const started = Date.now();
  const promise = run();
  await vi.runAllTimersAsync();
  const result = await promise;
  return { result, ms: Date.now() - started };
}

function reported(): string {
  return JSON.stringify(raiseAlert.mock.calls);
}

beforeEach(() => {
  vi.useFakeTimers();
  pending = [];
  for (const key of Object.keys(limits)) delete limits[key];
  for (const key of Object.keys(pastWarn)) delete pastWarn[key];
  verifyTurnstile.mockClear();
  verifyTurnstile.mockResolvedValue(true);
  raiseAlert.mockClear();
  rpc.mockClear();
  sendTouristCode.mockClear();
  sendTouristCode.mockResolvedValue("sent");
  signOut.mockClear();
  redirect.mockClear();
  setCurrencyCookie.mockClear();
  claims = null;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("requestTouristCode", () => {
  it("answers the generic success after exactly the padded time, then sends", async () => {
    const { result, ms } = await timed(() => requestTouristCode(request));
    expect(result).toEqual({ ok: true });
    expect(ms).toBe(platform.touristSignIn.answerMs);
    expect(sendTouristCode).not.toHaveBeenCalled();
    expect(pending).toHaveLength(1);
    await pending[0]?.();
    expect(sendTouristCode).toHaveBeenCalledWith("tourist.one@example.com", "ar");
  });

  it("gives the same answer at the same time whatever the send work finds or fails at", async () => {
    for (const outcome of ["staff", "not_tourist", "skipped"] as const) {
      sendTouristCode.mockResolvedValueOnce(outcome);
      pending = [];
      const { result, ms } = await timed(() => requestTouristCode(request));
      expect(result).toEqual({ ok: true });
      expect(ms).toBe(platform.touristSignIn.answerMs);
      await pending[0]?.();
    }
    sendTouristCode.mockRejectedValueOnce(
      new Error("Tourist sign in: making the code failed (x)."),
    );
    pending = [];
    const { result, ms } = await timed(() => requestTouristCode(request));
    expect(result).toEqual({ ok: true });
    expect(ms).toBe(platform.touristSignIn.answerMs);
    await pending[0]?.();
    expect(raiseAlert).toHaveBeenCalledWith(
      "Tourist sign in failed",
      { stage: "send", error: "Tourist sign in: making the code failed (x)." },
      "error",
    );
    expect(reported()).not.toContain("example.com");
  });

  it("checks Turnstile for the sign in action from the caller's address", async () => {
    await timed(() => requestTouristCode(request));
    expect(verifyTurnstile).toHaveBeenCalledWith({
      token: "token",
      remoteIp: "203.0.113.7",
      action: "tourist_sign_in",
    });
  });

  it("refuses a bad email or a failed bot check before any limit or send", async () => {
    expect(await requestTouristCode({ ...request, email: "not-an-email" })).toEqual({
      ok: false,
      code: "invalid_email",
    });
    verifyTurnstile.mockResolvedValueOnce(false);
    expect(await requestTouristCode(request)).toEqual({ ok: false, code: "bot_check_failed" });
    expect(rpc).not.toHaveBeenCalled();
    expect(pending).toHaveLength(0);
  });

  it("limits by address and by email, with keys that hold no address or email", async () => {
    await timed(() => requestTouristCode(request));
    const keys = consumed().map((args) => args.p_key);
    expect(keys[0]).toMatch(/^tsign:ip:[0-9a-f]{64}$/);
    expect(keys[1]).toMatch(/^tsign:email:[0-9a-f]{64}$/);
    expect(keys.join()).not.toMatch(/203\.0\.113\.7|example/i);
    expect(consumed()[0]).toMatchObject({
      p_max: platform.touristSignIn.request.ip,
      p_window_seconds: platform.touristSignIn.request.windowMinutes * 60,
    });
    expect(consumed()[1]).toMatchObject({ p_max: platform.touristSignIn.request.email });
  });

  it("caps sign in emails for everyone together, by the hour and then by the day (AC-9b)", async () => {
    const { hour, day, warnAt } = platform.touristSignIn.cap;
    expect(hour).toBeLessThan(day);
    expect(warnAt).toBeLessThan(day);
    await timed(() => requestTouristCode(request));
    expect(consumed()).toHaveLength(4);
    expect(consumed()[2]).toEqual({
      p_key: "tsign:global:hour",
      p_max: hour,
      p_window_seconds: 3600,
    });
    expect(consumed()[3]).toEqual({
      p_key: "tsign:global:day",
      p_max: day,
      p_window_seconds: 86400,
    });
    // The warning level is read without counting a second time.
    expect(rpc).toHaveBeenCalledWith("rate_limit_retry_after", {
      p_key: "tsign:global:day",
      p_max: warnAt,
      p_window_seconds: 86400,
    });
    expect(raiseAlert).not.toHaveBeenCalled();
    expect(pending).toHaveLength(1);
  });

  it("answers busy past the hourly cap, sends nothing, never spends the day, and alerts", async () => {
    limits["tsign:global:hour"] = 600;
    expect(await requestTouristCode(request)).toEqual({ ok: false, code: "busy" });
    expect(consumed().map((args) => args.p_key)).not.toContain("tsign:global:day");
    expect(pending).toHaveLength(0);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Tourist sign in cap reached",
      { scope: "hour" },
      "error",
    );
    expect(reported()).not.toContain("example.com");
  });

  it("answers busy past the daily cap for any email, and alerts", async () => {
    limits["tsign:global:day"] = 7200;
    for (const email of [EMAIL, "someone.else@example.org"]) {
      expect(await requestTouristCode({ ...request, email })).toEqual({ ok: false, code: "busy" });
    }
    expect(pending).toHaveLength(0);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Tourist sign in cap reached",
      { scope: "day" },
      "error",
    );
    expect(reported()).not.toMatch(/example\.(com|org)/);
  });

  it("still sends past the warning level, and warns the team", async () => {
    pastWarn["tsign:global:day"] = 3600;
    const { result } = await timed(() => requestTouristCode(request));
    expect(result).toEqual({ ok: true });
    expect(pending).toHaveLength(1);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Tourist sign in emails past the warning level",
      { warnAt: platform.touristSignIn.cap.warnAt, cap: platform.touristSignIn.cap.day },
      "warning",
    );
  });

  it("answers rate_limited with whole minutes, sends nothing, and alerts without the email", async () => {
    limits["tsign:ip"] = 61;
    expect(await requestTouristCode(request)).toEqual({
      ok: false,
      code: "rate_limited",
      minutes: 2,
    });
    delete limits["tsign:ip"];
    limits["tsign:email"] = 30;
    expect(await requestTouristCode(request)).toEqual({
      ok: false,
      code: "rate_limited",
      minutes: 1,
    });
    expect(pending).toHaveLength(0);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Tourist sign in limit reached",
      { scope: "email" },
      "warning",
    );
    expect(reported()).not.toContain("example.com");
  });

  it("answers unavailable on an unexpected failure, reporting no input", async () => {
    rpc.mockRejectedValueOnce(new Error("consumeRateLimit failed (08006)."));
    expect(await requestTouristCode(request)).toEqual({ ok: false, code: "unavailable" });
    expect(reported()).not.toContain("example.com");
    expect(reported()).not.toContain("token");
  });
});

describe("confirmTouristSession", () => {
  it("keeps a tourist session", async () => {
    claims = { sub: "u1", app_metadata: { account: "tourist" } };
    expect(await confirmTouristSession()).toEqual({ ok: true });
    expect(signOut).not.toHaveBeenCalled();
    expect(setCurrencyCookie).not.toHaveBeenCalled();
  });

  it("makes the account's saved currency this browser's (spec 0016 AC-7)", async () => {
    claims = {
      sub: "u1",
      app_metadata: { account: "tourist" },
      user_metadata: { currency: "JPY" },
    };
    expect(await confirmTouristSession()).toEqual({ ok: true });
    expect(setCurrencyCookie).toHaveBeenCalledWith("JPY");
    setCurrencyCookie.mockClear();
    claims = {
      sub: "u1",
      app_metadata: { account: "tourist" },
      user_metadata: { currency: "XYZ" },
    };
    expect(await confirmTouristSession()).toEqual({ ok: true });
    expect(setCurrencyCookie).not.toHaveBeenCalled();
  });

  it("leaves the saved currency for later with deferCurrency (spec 0036)", async () => {
    claims = {
      sub: "u1",
      app_metadata: { account: "tourist" },
      user_metadata: { currency: "JPY" },
    };
    expect(await confirmTouristSession({ deferCurrency: true })).toEqual({ ok: true });
    expect(setCurrencyCookie).not.toHaveBeenCalled();
  });

  it("signs out any other session in this browser at once", async () => {
    claims = { sub: "u2", app_metadata: {} };
    expect(await confirmTouristSession()).toEqual({ ok: false, code: "invalid_code" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("refuses without a session", async () => {
    expect(await confirmTouristSession()).toEqual({ ok: false, code: "invalid_code" });
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("applySavedTouristCurrency", () => {
  it("makes a tourist's saved currency this browser's", async () => {
    claims = {
      sub: "u1",
      app_metadata: { account: "tourist" },
      user_metadata: { currency: "JPY" },
    };
    await applySavedTouristCurrency();
    expect(setCurrencyCookie).toHaveBeenCalledWith("JPY");
  });

  it("changes nothing for another session or none", async () => {
    claims = { sub: "u2", app_metadata: {}, user_metadata: { currency: "JPY" } };
    await applySavedTouristCurrency();
    expect(setCurrencyCookie).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("signOutTourist", () => {
  function form(locale: string, returnTo?: string) {
    const data = new FormData();
    data.set("locale", locale);
    if (returnTo !== undefined) data.set("returnTo", returnTo);
    return data;
  }

  it("signs a tourist out of this browser and returns to the page it was pressed on", async () => {
    claims = { sub: "u1", app_metadata: { account: "tourist" } };
    await expect(signOutTourist(form("ar", "/ar/trips/blue-hole?adults=2"))).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(redirect).toHaveBeenCalledWith("/ar/trips/blue-hole?adults=2");
  });

  it("goes home from a page only a tourist can use, or from an unsafe return", async () => {
    claims = { sub: "u1", app_metadata: { account: "tourist" } };
    for (const [locale, returnTo, home] of [
      ["ar", "/ar/bookings", "/ar/"],
      ["en", "/account", "/"],
      ["en", "//evil.com", "/"],
      ["en", undefined, "/"],
    ] as const) {
      redirect.mockClear();
      await expect(signOutTourist(form(locale, returnTo))).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith(home);
    }
  });

  it("never signs a staff session out", async () => {
    claims = { sub: "s1", app_metadata: {}, amr: [{ method: "password" }] };
    await expect(signOutTourist(form("en", "/trips"))).rejects.toThrow("NEXT_REDIRECT");
    expect(signOut).not.toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith("/trips");
  });
});
