import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0012 AC-3, AC-4: the work behind "Send code". Staff emails get nothing and no auth user;
// `generateLink` (which would create a user) runs only for a new or known tourist; the email carries
// Supabase's own code and our own link, under a key that holds no token.

vi.mock("server-only", () => ({}));

type Answer = { data: unknown; error: { code?: string } | null };
let staffRow: Answer = { data: null, error: null };
let created: Answer = { data: { user: { id: "u-new" } }, error: null };
let touristCheck: Answer = { data: true, error: null };
let link: Answer;

const createUser = vi.fn<(input: Record<string, unknown>) => Promise<Answer>>(async () => created);
const generateLink = vi.fn<(input: Record<string, unknown>) => Promise<Answer>>(async () => link);
const deleteUser = vi.fn<(id: string) => Promise<Answer>>(async () => ({ data: {}, error: null }));
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<Answer>>(
  async () => touristCheck,
);
type StaffQuery = {
  select: () => StaffQuery;
  eq: (column: string, value: string) => StaffQuery;
  maybeSingle: () => Promise<Answer>;
};
const eq = vi.fn<(column: string, value: string) => StaffQuery>(() => query);
const query: StaffQuery = { select: () => query, eq, maybeSingle: async () => staffRow };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => query,
    schema: () => ({ rpc }),
    auth: { admin: { createUser, generateLink, deleteUser } },
  }),
}));

const sendEmail = vi.fn<(input: Record<string, unknown>) => Promise<{ status: "sent" }>>(
  async () => ({ status: "sent" }),
);
vi.mock("@/lib/email", async () => {
  const templates =
    await vi.importActual<typeof import("@/lib/email/templates")>("@/lib/email/templates");
  return { sendEmail, touristSignInEmail: templates.touristSignInEmail };
});

const { sendTouristCode, touristEmailHash, touristSignInKey, touristSignInUrl } =
  await import("./send-code");

const EMAIL = "tourist.one@example.com";
const HASHED = "3f".repeat(28);

beforeEach(() => {
  staffRow = { data: null, error: null };
  created = { data: { user: { id: "u-new" } }, error: null };
  touristCheck = { data: true, error: null };
  link = {
    data: {
      user: { id: "u-new", app_metadata: { account: "tourist" } },
      properties: { email_otp: "04817263", hashed_token: HASHED },
    },
    error: null,
  };
  for (const mock of [createUser, generateLink, deleteUser, rpc, eq, sendEmail]) mock.mockClear();
});

describe("sendTouristCode", () => {
  it("creates an unconfirmed tourist and emails Supabase's code and our link", async () => {
    expect(await sendTouristCode(EMAIL, "ar")).toBe("sent");
    expect(eq).toHaveBeenCalledWith("email", EMAIL);
    expect(createUser).toHaveBeenCalledWith({
      email: EMAIL,
      email_confirm: false,
      app_metadata: { account: "tourist", tourist_email: EMAIL },
      user_metadata: { locale: "ar" },
    });
    expect(generateLink).toHaveBeenCalledWith({ type: "magiclink", email: EMAIL });
    const message = sendEmail.mock.calls[0]?.[0] as {
      to: string;
      idempotencyKey: string;
      kind: string;
      email: { text: string; html: string };
    };
    expect(message.to).toBe(EMAIL);
    expect(message.kind).toBe("tourist_sign_in");
    expect(message.idempotencyKey).toBe(touristSignInKey("u-new", HASHED));
    expect(message.idempotencyKey).toMatch(/^tourist-sign-in:u-new:[0-9a-f]{16}$/);
    expect(message.idempotencyKey).not.toContain(HASHED);
    expect(message.email.text).toContain("04817263");
    expect(message.email.text).toContain(touristSignInUrl("ar", HASHED));
  });

  it("sends a returning tourist a new code without creating anyone", async () => {
    created = { data: null, error: { code: "email_exists" } };
    link = {
      data: {
        user: { id: "u-old", app_metadata: { account: "tourist" } },
        properties: { email_otp: "11112222", hashed_token: HASHED },
      },
      error: null,
    };
    expect(await sendTouristCode(EMAIL, "en")).toBe("sent");
    expect(rpc).toHaveBeenCalledWith("is_tourist_email", { p_email: EMAIL });
    expect(sendEmail).toHaveBeenCalledOnce();
  });

  it("writes to a returning tourist in their account's email language (spec 0016 AC-6)", async () => {
    created = { data: null, error: { code: "email_exists" } };
    link = {
      data: {
        user: {
          id: "u-old",
          app_metadata: { account: "tourist" },
          user_metadata: { locale: "ar" },
        },
        properties: { email_otp: "11112222", hashed_token: HASHED },
      },
      error: null,
    };
    expect(await sendTouristCode(EMAIL, "en")).toBe("sent");
    const message = sendEmail.mock.calls[0]?.[0] as { email: { text: string } };
    expect(message.email.text).toContain(touristSignInUrl("ar", HASHED));
    expect(message.email.text).toContain("استخدم هذا الرمز لتسجيل الدخول");
  });

  it("uses the page's language when the account has none saved", async () => {
    expect(await sendTouristCode(EMAIL, "ar")).toBe("sent");
    const message = sendEmail.mock.calls[0]?.[0] as { email: { text: string } };
    expect(message.email.text).toContain(touristSignInUrl("ar", HASHED));
  });

  it("gives a staff email nothing: no user, no code, no email", async () => {
    staffRow = { data: { user_id: "s1" }, error: null };
    expect(await sendTouristCode(EMAIL, "en")).toBe("staff");
    expect(createUser).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("gives an existing user without the tourist mark nothing, and makes no code for them", async () => {
    created = { data: null, error: { code: "email_exists" } };
    touristCheck = { data: false, error: null };
    expect(await sendTouristCode(EMAIL, "en")).toBe("not_tourist");
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends nothing when the link's user lacks the mark, and leaves an older user alone", async () => {
    link = {
      data: {
        user: {
          id: "u-x",
          app_metadata: {},
          created_at: new Date(Date.now() - 86_400_000).toISOString(),
        },
        properties: { email_otp: "04817263", hashed_token: HASHED },
      },
      error: null,
    };
    expect(await sendTouristCode(EMAIL, "en")).toBe("not_tourist");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("deletes a plain user that generateLink just made after the purge raced it (I2)", async () => {
    link = {
      data: {
        user: { id: "u-stray", app_metadata: {}, created_at: new Date().toISOString() },
        properties: { email_otp: "04817263", hashed_token: HASHED },
      },
      error: null,
    };
    expect(await sendTouristCode(EMAIL, "en")).toBe("not_tourist");
    expect(deleteUser).toHaveBeenCalledWith("u-stray");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("never deletes a confirmed or signed in user without the mark", async () => {
    for (const extra of [
      { email_confirmed_at: new Date().toISOString() },
      { last_sign_in_at: new Date().toISOString() },
    ]) {
      link = {
        data: {
          user: { id: "u-kept", app_metadata: {}, created_at: new Date().toISOString(), ...extra },
          properties: { email_otp: "04817263", hashed_token: HASHED },
        },
        error: null,
      };
      expect(await sendTouristCode(EMAIL, "en")).toBe("not_tourist");
    }
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("throws errors that carry codes only, never the email", async () => {
    staffRow = { data: null, error: { code: "08006" } };
    await expect(sendTouristCode(EMAIL, "en")).rejects.toThrow(/\(08006\)/);
    staffRow = { data: null, error: null };
    created = { data: null, error: { code: "unexpected_failure" } };
    await expect(sendTouristCode(EMAIL, "en")).rejects.toThrow("(unexpected_failure)");
    created = { data: { user: { id: "u-new" } }, error: null };
    link = { data: null, error: { code: "over_email_send_rate_limit" } };
    await expect(sendTouristCode(EMAIL, "en")).rejects.not.toThrow(/example\.com/);
  });

  it("refuses an unexpected code or link shape from Supabase Auth", async () => {
    link = {
      data: {
        user: { id: "u-new", app_metadata: { account: "tourist" } },
        properties: { email_otp: "123456", hashed_token: HASHED },
      },
      error: null,
    };
    await expect(sendTouristCode(EMAIL, "en")).rejects.toThrow("unexpected code or link");
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("helpers", () => {
  it("hashes the email for its limit key with the app secret", () => {
    const secret = "s".repeat(32);
    expect(touristEmailHash(EMAIL, secret)).toMatch(/^[0-9a-f]{64}$/);
    expect(touristEmailHash(EMAIL, secret)).not.toBe(touristEmailHash(EMAIL, "t".repeat(32)));
  });

  it("builds the link on our own origin and locale path", () => {
    expect(touristSignInUrl("ar", HASHED)).toMatch(/\/ar\/bookings\/sign-in\?token=3f3f/);
    expect(touristSignInUrl("en", HASHED)).not.toContain("/en/");
  });
});
