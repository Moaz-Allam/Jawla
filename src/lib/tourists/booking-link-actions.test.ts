import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";

// Spec 0020 AC-3 to AC-5 with the security review (2026-12-10): "Sign in and save my details". The
// token comes from the httpOnly cookie only. A bad, expired, or used link signs no one in and failed
// checks are counted per address; the account of the booking's lead email is signed in with the
// server's own client, which then saves the booking's details (keeping a saved name and
// nationality); a device signed in with that email only gets the details, one signed in with another
// email or a staff session is refused; nothing reported carries the email, the token, or the details.

vi.mock("server-only", () => ({}));
let jar: Record<string, string> = {};
const setCookie = vi.fn<(name: string, value: string, options: Record<string, unknown>) => void>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.9" }),
  cookies: async () => ({
    get: (name: string) => (name in jar ? { name, value: jar[name] } : undefined),
    getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
    set: setCookie,
  }),
}));
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
const warn = vi.fn();
vi.mock("@/lib/observability/logger", () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }));
const setCurrencyCookie = vi.fn(async () => undefined);
vi.mock("@/lib/fx/cookie", () => ({ setCurrencyCookie }));

type Session =
  { status: "anonymous" } | { status: "other" } | { status: "tourist"; email: string | null };
let session: Session = { status: "anonymous" };
vi.mock("./queries", () => ({ getTouristSession: async () => session }));

const USER_ID = "00000000-0000-4000-8000-0000000000a1";
const BOOKING_ID = "b0000000-0000-4000-8000-000000000001";
const EMAIL = "mona@example.com";
const REFERENCE = "BK-ABC123";

type Booking = {
  id: string;
  lead_email: string | null;
  lead_phone: string | null;
  lead_nationality: string | null;
  confirmed_at: string | null;
  details_erased_at: string | null;
  locale: string;
  travelers: { position: number; full_name: string }[];
};
let booking: Booking | null;
let retryAfter = 0;
let firstUse = true;
const rpc = vi.fn<
  (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: null }>
>(async (name) => {
  if (name === "rate_limit_retry_after") return { data: retryAfter, error: null };
  if (name === "consume_rate_limit") return { data: 0, error: null };
  if (name === "use_booking_sign_in_link") return { data: firstUse, error: null };
  throw new Error(`Unexpected rpc ${name}`);
});
const eq = vi.fn<(column: string, value: string) => { maybeSingle: () => Promise<unknown> }>(
  () => ({ maybeSingle: async () => ({ data: booking, error: null }) }),
);
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: () => ({ rpc }),
    from: () => ({ select: () => ({ eq }) }),
  }),
}));

let verifyError: { code: string } | null = null;
let claims: Record<string, unknown> | null;
const verifyOtp = vi.fn<
  (input: { token_hash: string; type: string }) => Promise<{ error: { code: string } | null }>
>(async () => ({ error: verifyError }));
const signOut = vi.fn(async () => ({ error: null }));
const client = {
  auth: { verifyOtp, getClaims: async () => ({ data: claims ? { claims } : null }), signOut },
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

type Prepared =
  | {
      outcome: "ready";
      user: { id: string; user_metadata: unknown };
      code: string;
      hashedToken: string;
    }
  | { outcome: "staff" | "not_tourist" };
let prepared: Prepared;
const prepareTouristSignIn = vi.fn<(email: string, locale: string) => Promise<Prepared>>(
  async () => prepared,
);
vi.mock("./send-code", () => ({ prepareTouristSignIn }));

type Details = { fullName: string; phone: string; nationality: string };
let savedDetails: Details | null = null;
let saveResult: { ok: true } | { ok: false; code: string } | Error = { ok: true };
const loadMyDetails = vi.fn<(client: unknown) => Promise<Details | null>>(async () => savedDetails);
const saveMyDetails = vi.fn<
  (details: unknown, client: unknown) => Promise<{ ok: true } | { ok: false; code: string }>
>(async () => {
  if (saveResult instanceof Error) throw saveResult;
  return saveResult;
});
vi.mock("./details", () => ({ loadMyDetails, saveMyDetails }));

const { bookingLinkToken, bookingSignInCookieName } = await import("./booking-link");
const { signInWithBookingLink } = await import("./booking-link-actions");

const COOKIE = bookingSignInCookieName(REFERENCE);

function calls(name: string) {
  return rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
}

function holdLink(subject = { bookingId: BOOKING_ID, leadEmail: EMAIL }, now = new Date()) {
  const token = bookingLinkToken(subject, now);
  jar[COOKIE] = token;
  return token;
}

const press = () => signInWithBookingLink({ reference: REFERENCE });

function expectCookieCleared() {
  expect(setCookie).toHaveBeenCalledWith(
    COOKIE,
    "",
    expect.objectContaining({ maxAge: 0, path: "/", httpOnly: true }),
  );
}

function expectNoSession() {
  expect(verifyOtp).not.toHaveBeenCalled();
  expect(saveMyDetails).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  jar = {};
  session = { status: "anonymous" };
  booking = {
    id: BOOKING_ID,
    lead_email: EMAIL,
    lead_phone: "+201001234567",
    lead_nationality: "EG",
    confirmed_at: "2026-12-10T10:00:00Z",
    details_erased_at: null,
    locale: "ar",
    travelers: [
      { position: 2, full_name: "Omar Adel" },
      { position: 1, full_name: "Mona Adel" },
    ],
  };
  retryAfter = 0;
  firstUse = true;
  verifyError = null;
  claims = {
    sub: USER_ID,
    email: EMAIL,
    app_metadata: { account: "tourist", tourist_email: EMAIL },
    user_metadata: { currency: "USD" },
  };
  prepared = {
    outcome: "ready",
    user: { id: USER_ID, user_metadata: {} },
    code: "12345678",
    hashedToken: "hashed-token-value",
  };
  savedDetails = null;
  saveResult = { ok: true };
});

describe("signInWithBookingLink", () => {
  it("signs the booking's tourist in once from the cookie's token, saves the booking's details with the same client, and keeps the saved currency (AC-3, AC-4)", async () => {
    const token = holdLink();
    await expect(press()).resolves.toEqual({ ok: true });
    expect(eq).toHaveBeenCalledWith("reference", REFERENCE);
    expect(calls("use_booking_sign_in_link")).toEqual([
      {
        p_booking_id: BOOKING_ID,
        p_expires_at: new Date(Number(token.split(".")[0]) * 1000).toISOString(),
      },
    ]);
    expect(prepareTouristSignIn).toHaveBeenCalledWith(EMAIL, "ar");
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "hashed-token-value", type: "email" });
    expect(loadMyDetails).toHaveBeenCalledWith(client);
    expect(saveMyDetails).toHaveBeenCalledWith(
      { fullName: "Mona Adel", phone: "+201001234567", nationality: "EG" },
      client,
    );
    expect(setCurrencyCookie).toHaveBeenCalledWith("USD");
    expectCookieCleared();
    expect(calls("consume_rate_limit")).toHaveLength(0);
    expect(signOut).not.toHaveBeenCalled();
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("keeps a saved name and nationality and takes the booking's phone, as checkout does (AC-4, spec 0019 AC-10)", async () => {
    holdLink();
    savedDetails = { fullName: "Mona A. Adel", phone: "+447700900123", nationality: "GB" };
    await expect(press()).resolves.toEqual({ ok: true });
    expect(saveMyDetails).toHaveBeenCalledWith(
      { fullName: "Mona A. Adel", phone: "+201001234567", nationality: "GB" },
      client,
    );
  });

  it("refuses a missing, malformed, or expired token, or a bad reference, before reading anything", async () => {
    const past = new Date(Date.now() - (platform.touristSignIn.bookingLinkHours * 3600 + 1) * 1000);
    const cases: Array<() => Promise<unknown>> = [
      () => press(),
      () => {
        jar[COOKIE] = "nonsense";
        return press();
      },
      () => {
        holdLink(undefined, past);
        return press();
      },
      () => {
        holdLink();
        return signInWithBookingLink({ reference: "bk-abc123" });
      },
      () => {
        holdLink();
        return signInWithBookingLink({ reference: "BK-ABC123/../x" });
      },
    ];
    for (const run of cases) {
      jar = {};
      await expect(run()).resolves.toEqual({ ok: false, code: "expired" });
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(eq).not.toHaveBeenCalled();
    expectNoSession();
  });

  it("never takes the token from the request, only from the cookie", async () => {
    const token = bookingLinkToken({ bookingId: BOOKING_ID, leadEmail: EMAIL });
    await expect(
      signInWithBookingLink({ reference: REFERENCE, token } as unknown as { reference: string }),
    ).resolves.toEqual({ ok: false, code: "expired" });
    expectNoSession();
  });

  it("counts a link that does not match the booking against the address and clears it (rule 9)", async () => {
    const cases: Array<() => void> = [
      () => holdLink({ bookingId: BOOKING_ID, leadEmail: "omar@example.com" }),
      () => holdLink({ bookingId: "b0000000-0000-4000-8000-000000000002", leadEmail: EMAIL }),
      () => {
        booking = null;
        holdLink();
      },
      () => {
        booking = { ...booking!, confirmed_at: null };
        holdLink();
      },
      () => {
        booking = { ...booking!, lead_email: null };
        holdLink();
      },
    ];
    for (const make of cases) {
      vi.clearAllMocks();
      jar = {};
      make();
      await expect(press()).resolves.toEqual({ ok: false, code: "expired" });
      const [counted] = calls("consume_rate_limit");
      expect(counted?.p_key).toMatch(/^tsign:booking-link:[0-9a-f]{64}$/);
      expect(counted?.p_max).toBe(platform.bookingLinkFailureLimit.attempts);
      expect(calls("use_booking_sign_in_link")).toHaveLength(0);
      expectCookieCleared();
      expectNoSession();
      booking = {
        ...booking!,
        id: BOOKING_ID,
        confirmed_at: "2026-12-10T10:00:00Z",
        lead_email: EMAIL,
      };
    }
  });

  it("stops at the address's limit without reading the booking", async () => {
    holdLink();
    retryAfter = 125;
    await expect(press()).resolves.toEqual({ ok: false, code: "rate_limited", minutes: 3 });
    expect(eq).not.toHaveBeenCalled();
    expectNoSession();
  });

  it("works once: a used link signs no one in and counts as a failed check (AC-3)", async () => {
    holdLink();
    firstUse = false;
    await expect(press()).resolves.toEqual({ ok: false, code: "expired" });
    expect(prepareTouristSignIn).not.toHaveBeenCalled();
    expect(calls("consume_rate_limit")).toHaveLength(1);
    expectCookieCleared();
    expectNoSession();
  });

  it("gives staff and unmarked users no session, and never replaces a staff session (spec 0012 AC-3, AC-10)", async () => {
    for (const outcome of ["staff", "not_tourist"] as const) {
      vi.clearAllMocks();
      holdLink();
      prepared = { outcome };
      await expect(press()).resolves.toEqual({ ok: false, code: "expired" });
      expectNoSession();
    }
    vi.clearAllMocks();
    holdLink();
    session = { status: "other" };
    await expect(press()).resolves.toEqual({ ok: false, code: "expired" });
    expect(rpc).not.toHaveBeenCalled();
    expectNoSession();
  });

  it("refuses when a session cookie is there but its claims could not be read", async () => {
    holdLink();
    jar["sb-127-auth-token"] = "base64-session";
    await expect(press()).resolves.toEqual({ ok: false, code: "unavailable" });
    expect(rpc).not.toHaveBeenCalled();
    expectNoSession();
  });

  it("only saves the details on a device already signed in with the booking's email", async () => {
    holdLink();
    session = { status: "tourist", email: EMAIL };
    await expect(press()).resolves.toEqual({ ok: true });
    expect(calls("use_booking_sign_in_link")).toHaveLength(1);
    expect(prepareTouristSignIn).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(saveMyDetails).toHaveBeenCalledWith(
      { fullName: "Mona Adel", phone: "+201001234567", nationality: "EG" },
      client,
    );
  });

  it("refuses a device signed in with another email, without using the link (security review)", async () => {
    for (const email of ["omar@example.com", null]) {
      vi.clearAllMocks();
      holdLink();
      session = { status: "tourist", email };
      await expect(press()).resolves.toEqual({ ok: false, code: "other_account" });
      expect(calls("use_booking_sign_in_link")).toHaveLength(0);
      expect(setCookie).not.toHaveBeenCalled();
      expectNoSession();
    }
  });

  it("signs out a session that is not the booking's tourist", async () => {
    for (const wrong of [
      { ...claims!, sub: "00000000-0000-4000-8000-0000000000b2" },
      { ...claims!, email: "omar@example.com" },
      { ...claims!, app_metadata: {} },
      null,
    ]) {
      vi.clearAllMocks();
      holdLink();
      claims = wrong;
      await expect(press()).resolves.toEqual({ ok: false, code: "unavailable" });
      expect(signOut).toHaveBeenCalledWith({ scope: "local" });
      expect(saveMyDetails).not.toHaveBeenCalled();
      expect(setCurrencyCookie).not.toHaveBeenCalled();
    }
  });

  it("reports a failed sign in with a stage and code only", async () => {
    const token = holdLink();
    verifyError = { code: "otp_expired" };
    await expect(press()).resolves.toEqual({ ok: false, code: "unavailable" });
    expect(raiseAlert).toHaveBeenCalledWith(
      "Booking email sign in failed",
      { stage: "verify", error: "Signing in failed (otp_expired)." },
      "error",
    );
    const reported = JSON.stringify(raiseAlert.mock.calls);
    for (const secret of [EMAIL, token, "Mona", "+20100", "hashed-token-value"]) {
      expect(reported).not.toContain(secret);
    }
  });

  it("signs in without saving when the booking's details were erased or no longer pass the checkout rules (AC-4)", async () => {
    const variants: Array<Partial<Booking>> = [
      { details_erased_at: "2026-12-10T11:00:00Z" },
      { lead_phone: "0100" },
      { travelers: [{ position: 2, full_name: "Omar Adel" }] },
    ];
    for (const change of variants) {
      holdLink();
      booking = { ...booking!, ...change };
      await expect(press()).resolves.toEqual({ ok: true });
      booking = {
        ...booking!,
        details_erased_at: null,
        lead_phone: "+201001234567",
        travelers: [{ position: 1, full_name: "Mona Adel" }],
      };
    }
    expect(saveMyDetails).not.toHaveBeenCalled();
    expect(verifyOtp).toHaveBeenCalledTimes(3);
  });

  it("never lets a failed save stop the sign in (AC-4)", async () => {
    for (const result of [
      { ok: false as const, code: "invalid_phone" },
      new Error("Saving details failed (500)."),
    ]) {
      vi.clearAllMocks();
      holdLink();
      saveResult = result;
      await expect(press()).resolves.toEqual({ ok: true });
      expect(warn).toHaveBeenCalledWith(
        "tourist.booking_link_details_not_saved",
        expect.any(Object),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain("Mona");
    }
  });
});
