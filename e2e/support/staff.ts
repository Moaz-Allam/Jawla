import { mkdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
// @ts-expect-error plain Node module without type declarations
import { SEED, seedAdminLogin, seedAgencyWithLogin } from "../../scripts/db-seed.mjs";
import { msUntilNextStep, totp } from "./totp";
import { visitorAddress } from "./trips";

// Helpers for the staff journeys. Accounts and passwords come from global-setup (seeded, random per
// run) or from a fresh agency each journey creates for itself.

export const seeded = {
  admin: {
    email: SEED.admin.email as string,
    password: () => required("E2E_ADMIN_PASSWORD"),
    // Spec 0011 AC-10: the seeded local admin's fixed authenticator key (public test data).
    totpKey: SEED.admin.totpKey as string,
  },
  agency: {
    email: SEED.agencyUser.email as string,
    password: () => required("E2E_AGENCY_PASSWORD"),
    nameAr: SEED.agency.nameAr as string,
  },
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run through \`npm run test:e2e\`.`);
  return value;
}

/** A unique suffix so parallel journeys never collide. */
export function unique(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * A new agency with an active login (no forced password change), created through the admin API, with
 * the required payout step done unless `payout: false` (spec 0028).
 */
export async function freshAgencyLogin(label: string, options: { payout?: boolean } = {}) {
  const id = unique();
  const login = {
    slug: `e2e-${label}-${id}`,
    name: `E2E ${label} ${id}`,
    email: `e2e-${label}-${id}@leal.local`,
    displayName: `E2E ${label} staff`,
    password: `e2e-${id}-passphrase`,
  };
  const created = (await seedAgencyWithLogin({ ...login, ...options })) as {
    agencyId: string;
    userId: string;
  };
  return { ...login, ...created };
}

/** A new admin login with no authenticator yet (spec 0011 AC-10): signing in starts setup. */
export async function freshAdminLogin(label: string) {
  const id = unique();
  const login = {
    email: `e2e-admin-${label}-${id}@leal.local`,
    displayName: `E2E admin ${label}`,
    password: `e2e-${id}-passphrase`,
  };
  const created = (await seedAdminLogin(login)) as { userId: string };
  return { ...login, ...created };
}

// Spec 0011 build notes: Supabase Auth ends a user's other password only sessions when one session
// passes the code, and two verifies of one factor at once fail one of them. So sign ins of the
// shared seeded admin take turns across workers, from the password to the code (aal2 sessions are
// never ended by another sign in, so the rest of each journey runs in parallel).
const ADMIN_LOCK = join(tmpdir(), "leal-e2e-seeded-admin-sign-in.lock");

async function withSeededAdminLock<T>(page: Page, run: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      mkdirSync(ADMIN_LOCK);
      break;
    } catch {
      // A held lock is touched every 5 seconds, so one untouched for a minute was left by a crashed
      // run (G2 review: a slow sign in must never lose its lock while it holds it).
      try {
        if (Date.now() - statSync(ADMIN_LOCK).mtimeMs > 60_000)
          rmSync(ADMIN_LOCK, { recursive: true });
      } catch {
        // released meanwhile
      }
      await page.waitForTimeout(200);
    }
  }
  const heartbeat = setInterval(() => {
    try {
      const now = new Date();
      utimesSync(ADMIN_LOCK, now, now);
    } catch {
      // released
    }
  }, 5_000);
  try {
    return await run();
  } finally {
    clearInterval(heartbeat);
    rmSync(ADMIN_LOCK, { recursive: true, force: true });
  }
}

/**
 * Signs in through the real login page (browser side Supabase Auth, AC-1). For the seeded admin it
 * then enters the authenticator code (spec 0011), unless `password only` is asked for; a refused
 * sign in (an alert on the login page) returns without one.
 */
export async function signIn(
  page: Page,
  email: string,
  password: string,
  locale: "en" | "ar" = "en",
  options: { totpKey?: string; passwordOnly?: boolean } = {},
) {
  if (email === seeded.admin.email && !options.passwordOnly) {
    return withSeededAdminLock(page, () => signInSteps(page, email, password, locale, options));
  }
  return signInSteps(page, email, password, locale, options);
}

async function signInSteps(
  page: Page,
  email: string,
  password: string,
  locale: "en" | "ar",
  options: { totpKey?: string; passwordOnly?: boolean },
) {
  // Spec 0023 AC-3: staff sign in is limited per network address, so every sign in comes from its
  // own address (as parallel journeys would on real networks).
  await page.setExtraHTTPHeaders(visitorAddress());
  await page.goto(locale === "ar" ? "/ar/login" : "/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await submitStaffLogin(page);

  const totpKey = options.totpKey ?? (email === seeded.admin.email ? seeded.admin.totpKey : null);
  if (!totpKey || options.passwordOnly) return;
  const landed = await Promise.race([
    page
      .waitForURL(/\/account\/two-step(?:[?#].*)?$/, { timeout: 30_000 })
      .then(() => "code")
      .catch(() => "timeout"),
    pageAlert(page)
      .first()
      .waitFor({ timeout: 30_000 })
      .then(() => "refused")
      .catch(() => "timeout"),
  ]);
  if (landed === "code") await enterTwoStepCode(page, totpKey);
}

/** Clicks "Sign in" once the security check (Turnstile, spec 0023) has given its token. */
export async function submitStaffLogin(page: Page) {
  const submit = page.locator('form:has(input[name="password"]) button[type="submit"]');
  await expect(submit).toBeEnabled({ timeout: 20_000 });
  await submit.click();
}

/**
 * Enters the current code on /account/two-step (spec 0011 AC-10): computed right before submitting,
 * and tried once more with the next step's code if it was refused at a step boundary.
 */
export async function enterTwoStepCode(page: Page, totpKey: string) {
  const field = page.getByLabel("6 digit code");
  const submit = page.getByRole("button", { name: "Continue" });
  await expect(submit).toBeEnabled();
  for (let attempt = 0; attempt < 2; attempt++) {
    // Never submit in the last second of a step.
    if (msUntilNextStep() < 1500) await page.waitForTimeout(msUntilNextStep() + 300);
    await field.fill(totp(totpKey));
    await submit.click();
    const outcome = await Promise.race([
      page
        .waitForURL((url) => !url.pathname.endsWith("/account/two-step"), { timeout: 30_000 })
        .then(() => "in")
        .catch(() => "timeout"),
      pageAlert(page)
        .filter({ hasText: "That code didn't work" })
        .waitFor({ timeout: 30_000 })
        .then(() => "refused")
        .catch(() => "timeout"),
    ]);
    if (outcome === "in") return;
    await page.waitForTimeout(msUntilNextStep() + 300);
  }
  throw new Error("The authenticator code was refused twice.");
}

export async function expectPath(page: Page, path: string | RegExp) {
  await expect(page).toHaveURL(
    typeof path === "string" ? new RegExp(`^[^?#]*${escape(path)}(?:[?#].*)?$`) : path,
  );
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The page's own alert, not Next's hidden route announcer (which also has role="alert"). */
export function pageAlert(page: Page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer__)');
}
