import { expect, test } from "@playwright/test";
// @ts-expect-error plain Node module without type declarations
import { localAdminClient, localPublicClient } from "../scripts/db-seed.mjs";
import { localSql } from "./support/db";
import { unique } from "./support/staff";
import { msUntilNextStep, totp } from "./support/totp";

// Spec 0011 AC-0: what Supabase Auth itself guarantees, proved on the LOCAL stack before anything is
// built on it. No browser and no app pages: the Auth API directly, as an attacker holding only the
// password would call it. Runs inside `npm run test:e2e`.

// Typed loosely on purpose: Supabase clients are created only in their doors (rule 4); the local
// ones come from scripts/db-seed.mjs, which refuses any non local URL.
type AuthClient = {
  auth: {
    signInWithPassword(c: { email: string; password: string }): Promise<{
      data: { session: { access_token: string } };
      error: Error | null;
    }>;
    getSession(): Promise<{ data: { session: { access_token: string } | null } }>;
    updateUser(p: { password?: string; email?: string }): Promise<{
      error: (Error & { code?: string }) | null;
    }>;
    refreshSession(): Promise<{
      data: { session: { access_token: string } | null };
      error: Error | null;
    }>;
    mfa: {
      enroll(p: { factorType: "totp"; friendlyName: string }): Promise<{
        data: { id: string; totp: { secret: string } };
        error: (Error & { code?: string }) | null;
      }>;
      unenroll(p: { factorId: string }): Promise<{ error: (Error & { code?: string }) | null }>;
      challenge(p: { factorId: string }): Promise<{ data: { id: string }; error: Error | null }>;
      verify(p: { factorId: string; challengeId: string; code: string }): Promise<{
        error: Error | null;
      }>;
    };
  };
};

function aalOf(accessToken: string): string | undefined {
  const payload = JSON.parse(Buffer.from(accessToken.split(".")[1]!, "base64url").toString("utf8"));
  return payload.aal;
}

async function passwordSession(email: string, password: string): Promise<AuthClient> {
  const client = localPublicClient() as AuthClient;
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  expect(aalOf(data.session.access_token)).toBe("aal1");
  return client;
}

async function currentAal(client: AuthClient): Promise<string | undefined> {
  const { data } = await client.auth.getSession();
  return aalOf(data.session!.access_token);
}

async function verifyCode(client: AuthClient, factorId: string, code: string) {
  const challenge = await client.auth.mfa.challenge({ factorId });
  if (challenge.error) return challenge.error;
  const verified = await client.auth.mfa.verify({
    factorId,
    challengeId: challenge.data.id,
    code,
  });
  return verified.error;
}

test.describe.configure({ mode: "serial" });

test("AC-0: a password only session cannot swap a verified authenticator; aal survives refresh", async () => {
  test.setTimeout(90_000);
  const secretAdmin = localAdminClient();
  const email = `e2e-ac0-${unique()}@leal.local`;
  const password = `e2e-${unique()}-passphrase`;
  const created = await secretAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error) throw created.error;
  const userId = created.data.user.id;

  try {
    // Setup: enroll and verify one authenticator, reaching aal2.
    const first = await passwordSession(email, password);
    const enrolled = await first.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `AC-0 ${unique()}`,
    });
    if (enrolled.error) throw enrolled.error;
    const factorId = enrolled.data.id;
    const key = enrolled.data.totp.secret;
    expect(key).toMatch(/^[A-Z2-7]+=*$/);

    // Keep the reuse check inside one 30 second step.
    if (msUntilNextStep() < 15_000)
      await new Promise((r) => setTimeout(r, msUntilNextStep() + 500));
    const code = totp(key);
    expect(await verifyCode(first, factorId, code)).toBeNull();
    expect(await currentAal(first)).toBe("aal2");

    // The local auth.mfa_factors.secret is the plain base32 key (no column encryption locally), so
    // `db:seed` can insert a fixed key (AC-10). Checked without printing it.
    const stored = localSql(`select secret from auth.mfa_factors where id = '${factorId}';`);
    expect(stored.includes(key)).toBe(true);

    // An aal2 session stays aal2 after a refresh (AC-6).
    const refreshed2 = await first.auth.refreshSession();
    if (refreshed2.error) throw refreshed2.error;
    expect(aalOf(refreshed2.data.session!.access_token)).toBe("aal2");

    // Recorded fact: Supabase ACCEPTS the same code again within its step (no used code list), so a
    // code seen over a shoulder works for about 30 seconds. Accepted pilot risk (tracker). It also
    // means parallel e2e sign ins of the seeded admin need no separate admins. If this ever flips,
    // revisit AC-10.
    const replayer = await passwordSession(email, password);
    expect(await verifyCode(replayer, factorId, code)).toBeNull();
    expect(await currentAal(replayer)).toBe("aal2");

    // The attacker: a password only session.
    const aal1 = await passwordSession(email, password);

    // 1. Unenrolling the verified factor at aal1 is refused.
    const unenroll = await aal1.auth.mfa.unenroll({ factorId });
    expect(unenroll.error?.code).toBe("insufficient_aal");

    // 2. Enrolling another factor at aal1 is refused (so no second factor can raise the session).
    const second = await aal1.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `AC-0 second ${unique()}`,
    });
    expect(second.error?.code).toBe("insufficient_aal");
    expect(await currentAal(aal1)).toBe("aal1");

    // The verified factor is still there and still the only verified one.
    const factors = await secretAdmin.auth.admin.mfa.listFactors({ userId });
    if (factors.error) throw factors.error;
    const verified = factors.data.factors.filter(
      (f: { status: string }) => f.status === "verified",
    );
    expect(verified.map((f: { id: string }) => f.id)).toEqual([factorId]);

    // G2 review L3: a password only session cannot change the password or the email either (else
    // whoever has only the password could lock the admin out).
    const passwordChange = await aal1.auth.updateUser({ password: `e2e-${unique()}-other` });
    expect(passwordChange.error?.code).toBe("insufficient_aal");
    const emailChange = await aal1.auth.updateUser({
      email: `e2e-ac0-other-${unique()}@leal.local`,
    });
    expect(emailChange.error?.code).toBe("insufficient_aal");

    // 3. An aal1 session stays aal1 after a refresh.
    const refreshed1 = await aal1.auth.refreshSession();
    if (refreshed1.error) throw refreshed1.error;
    expect(aalOf(refreshed1.data.session!.access_token)).toBe("aal1");
  } finally {
    await secretAdmin.auth.admin.deleteUser(userId);
  }
});

test("G2 review L1: a factor left pending during setup is dropped once the admin's factor is verified", async () => {
  test.setTimeout(60_000);
  const secretAdmin = localAdminClient();
  const email = `e2e-l1-${unique()}@leal.local`;
  const password = `e2e-${unique()}-passphrase`;
  const created = await secretAdmin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const userId = created.data.user.id;
  try {
    // The admin and an attacker who has the password both start a setup (two pending factors).
    const owner = await passwordSession(email, password);
    const attacker = await passwordSession(email, password);
    const mine = await owner.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `L1 ${unique()}`,
    });
    if (mine.error) throw mine.error;
    const theirs = await attacker.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `L1 attacker ${unique()}`,
    });
    if (theirs.error) throw theirs.error;

    // The admin finishes first.
    expect(await verifyCode(owner, mine.data.id, totp(mine.data.totp.secret))).toBeNull();

    // The attacker's pending factor can no longer raise any password only session.
    const later = await passwordSession(email, password);
    const swap = await verifyCode(later, theirs.data.id, totp(theirs.data.totp.secret));
    expect(swap).not.toBeNull();
    expect(await currentAal(later)).toBe("aal1");
    const factors = await secretAdmin.auth.admin.mfa.listFactors({ userId });
    if (factors.error) throw factors.error;
    expect(factors.data.factors.map((f: { id: string }) => f.id)).toEqual([mine.data.id]);
  } finally {
    await secretAdmin.auth.admin.deleteUser(userId);
  }
});
