import { expect, type Page } from "@playwright/test";
// @ts-expect-error plain Node module without type declarations
import { SEED, seedAgencyWithLogin } from "../../scripts/db-seed.mjs";

// Helpers for the staff journeys. Accounts and passwords come from global-setup (seeded, random per
// run) or from a fresh agency each journey creates for itself.

export const seeded = {
  admin: { email: SEED.admin.email as string, password: () => required("E2E_ADMIN_PASSWORD") },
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

/** A new agency with an active login (no forced password change), created through the admin API. */
export async function freshAgencyLogin(label: string) {
  const id = unique();
  const login = {
    slug: `e2e-${label}-${id}`,
    name: `E2E ${label} ${id}`,
    email: `e2e-${label}-${id}@jawla.local`,
    displayName: `E2E ${label} staff`,
    password: `e2e-${id}-passphrase`,
  };
  const created = (await seedAgencyWithLogin(login)) as { agencyId: string; userId: string };
  return { ...login, ...created };
}

/** Signs in through the real login page (browser side Supabase Auth, AC-1). */
export async function signIn(
  page: Page,
  email: string,
  password: string,
  locale: "en" | "ar" = "en",
) {
  await page.goto(locale === "ar" ? "/ar/login" : "/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('form:has(input[name="password"]) button[type="submit"]').click();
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
