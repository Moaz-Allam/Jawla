import { expect, test } from "@playwright/test";
// @ts-expect-error plain Node module without type declarations
import { localAdminClient, localPublicClient } from "../scripts/db-seed.mjs";
import { localSql } from "./support/db";
import { unique } from "./support/staff";
import { totp } from "./support/totp";

// Spec 0012 AC-0: what Supabase Auth itself does for tourist sign in, proved on the LOCAL stack
// (sign up off, `otp_length = 8`, `otp_expiry = 600`) before anything was built on it, and kept in
// the e2e suite so a platform change fails loudly. No browser and no app pages: the Auth API
// directly. Runs inside `npm run test:e2e` (CI runs the stack without Mailpit, so "sends no email"
// is shown by `generateLink` answering without any mail server; it was also checked against the local
// Mailpit on 2026-12-05).

type Session = { access_token: string };
type AuthError = (Error & { code?: string }) | null;
type PublicClient = {
  auth: {
    verifyOtp(
      p: { email: string; token: string; type: "email" } | { token_hash: string; type: "email" },
    ): Promise<{ data: { session: Session | null }; error: AuthError }>;
    signInWithOtp(p: { email: string }): Promise<{ error: AuthError }>;
    signInWithPassword(p: { email: string; password: string }): Promise<{
      data: { session: Session };
      error: AuthError;
    }>;
    refreshSession(): Promise<{ data: { session: Session | null }; error: AuthError }>;
  };
};
type LinkProperties = { email_otp: string; hashed_token: string; verification_type: string };
type AdminClient = {
  auth: {
    admin: {
      createUser(p: Record<string, unknown>): Promise<{
        data: { user: { id: string; app_metadata: Record<string, unknown> } };
        error: AuthError;
      }>;
      generateLink(p: { type: "magiclink"; email: string }): Promise<{
        data: { properties: LinkProperties; user: { app_metadata: Record<string, unknown> } };
        error: AuthError;
      }>;
      deleteUser(id: string): Promise<{ error: AuthError }>;
    };
  };
};

function claimsOf(token: string): {
  amr?: { method: string }[];
  app_metadata?: { account?: string };
} {
  return JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"));
}

function userRow(id: string): { confirmed: boolean; recovery: string | null } {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Unexpected user id.");
  const out = localSql(
    `select json_build_object('confirmed', email_confirmed_at is not null, 'recovery', recovery_sent_at, 'confirmation', confirmation_sent_at) as row from auth.users where id = '${id}';`,
  );
  const match = /"row":\s*(\{[^}]*\})/.exec(out);
  if (!match) throw new Error("User row not found.");
  const row = JSON.parse(match[1]!);
  expect(row.confirmation).toBeNull();
  return { confirmed: row.confirmed, recovery: row.recovery };
}

test.describe.configure({ mode: "serial" });

test("AC-0: admin generated codes and links sign a tourist in once, within 10 minutes, as amr otp", async () => {
  test.setTimeout(90_000);
  const admin = localAdminClient() as AdminClient;
  const email = `e2e-ac0-tourist-${unique()}@leal.local`;
  const ids: string[] = [];
  try {
    // A new, unconfirmed tourist marked in app metadata (only the secret key can write it).
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: false,
      app_metadata: { account: "tourist" },
      user_metadata: { locale: "ar" },
    });
    if (created.error) throw created.error;
    const id = created.data.user.id;
    ids.push(id);
    expect(created.data.user.app_metadata.account).toBe("tourist");
    expect(userRow(id)).toEqual({ confirmed: false, recovery: null });

    // Asking again for the same email answers `email_exists` (fine for AC-3).
    const again = await admin.auth.admin.createUser({ email, email_confirm: false });
    expect(again.error?.code).toBe("email_exists");

    // generateLink: an 8 digit code, a hashed token, type magiclink, and the mark on the user.
    const first = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (first.error) throw first.error;
    expect(first.data.properties.email_otp).toMatch(/^\d{8}$/);
    expect(first.data.properties.hashed_token).toMatch(/^[A-Za-z0-9_-]{16,256}$/);
    expect(first.data.properties.verification_type).toBe("magiclink");
    expect(first.data.user.app_metadata.account).toBe("tourist");
    // The last code sent is recorded in recovery_sent_at (AC-14's purge reads it).
    expect(userRow(id).recovery).not.toBeNull();

    // A second request replaces the first: the first code no longer works.
    const second = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (second.error) throw second.error;
    const stale = await (localPublicClient() as PublicClient).auth.verifyOtp({
      email,
      token: first.data.properties.email_otp,
      type: "email",
    });
    expect(stale.error?.code).toBe("otp_expired");

    // The code signs in (type email), confirms the email, and works once.
    const browser = localPublicClient() as PublicClient;
    const signedIn = await browser.auth.verifyOtp({
      email,
      token: second.data.properties.email_otp,
      type: "email",
    });
    if (signedIn.error) throw signedIn.error;
    const claims = claimsOf(signedIn.data.session!.access_token);
    expect(claims.amr?.map((entry) => entry.method)).toEqual(["otp"]);
    expect(claims.app_metadata?.account).toBe("tourist");
    expect(userRow(id).confirmed).toBe(true);
    const refreshed = await browser.auth.refreshSession();
    if (refreshed.error) throw refreshed.error;
    expect(claimsOf(refreshed.data.session!.access_token).amr?.map((e) => e.method)).toEqual([
      "otp",
    ]);
    const reuse = await (localPublicClient() as PublicClient).auth.verifyOtp({
      email,
      token: second.data.properties.email_otp,
      type: "email",
    });
    expect(reuse.error?.code).toBe("otp_expired");

    // A returning (confirmed) tourist: the link's hashed token signs in with type email, once, and
    // spends the code of the same request too.
    const returning = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (returning.error) throw returning.error;
    expect(returning.data.properties.verification_type).toBe("magiclink");
    const viaLink = await (localPublicClient() as PublicClient).auth.verifyOtp({
      token_hash: returning.data.properties.hashed_token,
      type: "email",
    });
    if (viaLink.error) throw viaLink.error;
    expect(claimsOf(viaLink.data.session!.access_token).amr?.map((e) => e.method)).toEqual(["otp"]);
    const linkAgain = await (localPublicClient() as PublicClient).auth.verifyOtp({
      token_hash: returning.data.properties.hashed_token,
      type: "email",
    });
    expect(linkAgain.error?.code).toBe("otp_expired");
    const codeOfLink = await (localPublicClient() as PublicClient).auth.verifyOtp({
      email,
      token: returning.data.properties.email_otp,
      type: "email",
    });
    expect(codeOfLink.error?.code).toBe("otp_expired");

    // A new tourist's link (type email) works on first use too.
    const linkEmail = `e2e-ac0-link-${unique()}@leal.local`;
    const linkUser = await admin.auth.admin.createUser({
      email: linkEmail,
      email_confirm: false,
      app_metadata: { account: "tourist" },
    });
    if (linkUser.error) throw linkUser.error;
    ids.push(linkUser.data.user.id);
    const newLink = await admin.auth.admin.generateLink({ type: "magiclink", email: linkEmail });
    if (newLink.error) throw newLink.error;
    const newViaLink = await (localPublicClient() as PublicClient).auth.verifyOtp({
      token_hash: newLink.data.properties.hashed_token,
      type: "email",
    });
    expect(newViaLink.error).toBeNull();
    expect(userRow(linkUser.data.user.id).confirmed).toBe(true);

    // A code older than 600 seconds is refused.
    const aged = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (aged.error) throw aged.error;
    localSql(
      `update auth.users set recovery_sent_at = now() - interval '601 seconds' where id = '${id}';`,
    );
    const expired = await (localPublicClient() as PublicClient).auth.verifyOtp({
      email,
      token: aged.data.properties.email_otp,
      type: "email",
    });
    expect(expired.error?.code).toBe("otp_expired");
  } finally {
    for (const id of ids) await admin.auth.admin.deleteUser(id);
  }
});

test("AC-0: a password session says amr password after a refresh; sign up stays off", async () => {
  const admin = localAdminClient() as AdminClient;
  const email = `e2e-ac0-password-${unique()}@leal.local`;
  const password = `e2e-${unique()}-passphrase`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  try {
    const browser = localPublicClient() as PublicClient;
    const signedIn = await browser.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    expect(claimsOf(signedIn.data.session.access_token).amr?.map((e) => e.method)).toEqual([
      "password",
    ]);
    const refreshed = await browser.auth.refreshSession();
    if (refreshed.error) throw refreshed.error;
    expect(claimsOf(refreshed.data.session!.access_token).amr?.map((e) => e.method)).toEqual([
      "password",
    ]);

    // Supabase's own sign in by email for an unknown address: sign up is off, no user is created.
    const stranger = `e2e-ac0-unknown-${unique()}@leal.local`;
    const refused = await (localPublicClient() as PublicClient).auth.signInWithOtp({
      email: stranger,
    });
    expect(refused.error?.code).toBe("signup_disabled");
    expect(localSql(`select count(*) as n from auth.users where email = '${stranger}';`)).toMatch(
      /"n":\s*0\b/,
    );
  } finally {
    await admin.auth.admin.deleteUser(created.data.user.id);
  }
});

test("AC-0: a database function owned by the migration role can delete an auth user", async () => {
  const admin = localAdminClient() as AdminClient;
  const created = await admin.auth.admin.createUser({
    email: `e2e-ac0-purge-${unique()}@leal.local`,
    email_confirm: false,
    app_metadata: { account: "tourist" },
  });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  try {
    // private.purge_unconfirmed_tourists (AC-14) is such a function; age this user past 24 hours.
    localSql(`update auth.users set created_at = now() - interval '25 hours' where id = '${id}';`);
    localSql("select private.purge_unconfirmed_tourists();");
    expect(localSql(`select count(*) as n from auth.users where id = '${id}';`)).toMatch(
      /"n":\s*0\b/,
    );
  } finally {
    await admin.auth.admin.deleteUser(id).catch(() => undefined);
  }
});

type SessionClient = {
  auth: {
    signInWithPassword(p: { email: string; password: string }): Promise<{
      data: { session: Session };
      error: AuthError;
    }>;
    verifyOtp(p: { email: string; token: string; type: "email" }): Promise<{
      data: { session: Session | null };
      error: AuthError;
    }>;
    updateUser(p: { email: string }): Promise<{ error: AuthError }>;
    refreshSession(): Promise<{ data: { session: Session | null }; error: AuthError }>;
    mfa: {
      enroll(p: { factorType: "totp" }): Promise<{
        data: { id: string; totp: { secret: string } };
        error: AuthError;
      }>;
      challenge(p: { factorId: string }): Promise<{ data: { id: string }; error: AuthError }>;
      verify(p: { factorId: string; challengeId: string; code: string }): Promise<{
        data: { access_token: string };
        error: AuthError;
      }>;
    };
  };
};

test("AC-17: an admin's token still lists the password after the TOTP step and a refresh", async () => {
  const admin = localAdminClient() as AdminClient;
  const email = `e2e-ac0-totp-${unique()}@leal.local`;
  const password = `e2e-${unique()}-passphrase`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  try {
    const browser = localPublicClient() as SessionClient;
    const signedIn = await browser.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    const factor = await browser.auth.mfa.enroll({ factorType: "totp" });
    if (factor.error) throw factor.error;
    const challenge = await browser.auth.mfa.challenge({ factorId: factor.data.id });
    if (challenge.error) throw challenge.error;
    const verified = await browser.auth.mfa.verify({
      factorId: factor.data.id,
      challengeId: challenge.data.id,
      code: totp(factor.data.totp.secret),
    });
    if (verified.error) throw verified.error;
    // Sorted: Supabase orders `amr` by time, so the order depends on whether the password and the
    // TOTP step fell in the same second (it flipped on a CI runner, 2026-12-06). Every check of `amr`
    // (`private.current_login()`'s `@>`, `hasPasswordSignIn`'s `.some`) ignores the order.
    const methods = (token: string) =>
      (claimsOf(token).amr?.map((entry) => entry.method) ?? []).sort();
    expect(methods(verified.data.access_token)).toEqual(["password", "totp"]);
    const refreshed = await browser.auth.refreshSession();
    if (refreshed.error) throw refreshed.error;
    expect(methods(refreshed.data.session!.access_token)).toEqual(["password", "totp"]);
  } finally {
    await admin.auth.admin.deleteUser(created.data.user.id);
  }
});

test("a tourist cannot move their account to another email with their own session (rule 9)", async () => {
  const admin = localAdminClient() as AdminClient;
  const email = `e2e-ac0-move-${unique()}@example.com`;
  const other = `e2e-ac0-other-${unique()}@example.com`;
  const created = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
    app_metadata: { account: "tourist", tourist_email: email },
  });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  try {
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (link.error) throw link.error;
    const browser = localPublicClient() as SessionClient;
    const signedIn = await browser.auth.verifyOtp({
      email,
      token: link.data.properties.email_otp,
      type: "email",
    });
    if (signedIn.error) throw signedIn.error;
    // Supabase keeps the change pending until the new inbox confirms it; the email stays.
    await browser.auth.updateUser({ email: other });
    const row = localSql(
      `select count(*) as n from auth.users where id = '${id}' and email = '${email}';`,
    );
    expect(row).toMatch(/"n":\s*1\b/);
  } finally {
    await admin.auth.admin.deleteUser(id);
  }
});

type AccountClient = {
  auth: {
    verifyOtp(p: { email: string; token: string; type: "email" }): Promise<{
      data: { session: Session | null };
      error: AuthError;
    }>;
    updateUser(p: { data: Record<string, unknown> }): Promise<{ error: AuthError }>;
    signOut(p: { scope: "global" | "local" }): Promise<{ error: AuthError }>;
    refreshSession(): Promise<{ data: { session: Session | null }; error: AuthError }>;
  };
};

test("spec 0016 AC-7, AC-8: a tourist writes only user_metadata; a global sign out ends every refresh token", async () => {
  const admin = localAdminClient() as AdminClient;
  const email = `e2e-global-${unique()}@example.com`;
  const created = await admin.auth.admin.createUser({
    email,
    email_confirm: false,
    app_metadata: { account: "tourist", tourist_email: email },
  });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  const signInOnce = async () => {
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (link.error) throw link.error;
    const client = localPublicClient() as AccountClient;
    const signedIn = await client.auth.verifyOtp({
      email,
      token: link.data.properties.email_otp,
      type: "email",
    });
    if (signedIn.error) throw signedIn.error;
    return client;
  };
  try {
    const phone = await signInOnce();
    const laptop = await signInOnce();

    // The account's preferences go in user_metadata; an `account` key there changes nothing, and the
    // tourist mark stays in app_metadata, which only the secret key writes.
    const saved = await phone.auth.updateUser({
      data: { locale: "ar", currency: "JPY", account: "staff" },
    });
    expect(saved.error).toBeNull();
    const row = localSql(
      `select json_build_object('mark', raw_app_meta_data ->> 'account', 'locale', raw_user_meta_data ->> 'locale', 'currency', raw_user_meta_data ->> 'currency') as row from auth.users where id = '${id}';`,
    );
    const values = JSON.parse(/"row":\s*(\{[^}]*\})/.exec(row)![1]!);
    expect(values).toEqual({ mark: "tourist", locale: "ar", currency: "JPY" });

    // A fresh token carries the saved preferences (the sign in applies the currency, AC-7).
    const fresh = await laptop.auth.refreshSession();
    if (fresh.error) throw fresh.error;
    const freshClaims = JSON.parse(
      Buffer.from(fresh.data.session!.access_token.split(".")[1]!, "base64url").toString("utf8"),
    );
    expect(freshClaims.user_metadata).toMatchObject({ locale: "ar", currency: "JPY" });
    expect(freshClaims.app_metadata.account).toBe("tourist");

    // AC-8: sign out everywhere from the phone; the laptop's refresh token stops working at once.
    const out = await phone.auth.signOut({ scope: "global" });
    expect(out.error).toBeNull();
    const refreshed = await laptop.auth.refreshSession();
    expect(refreshed.error).not.toBeNull();
    expect(refreshed.data.session).toBeNull();
  } finally {
    await admin.auth.admin.deleteUser(id);
  }
});
