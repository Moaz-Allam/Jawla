import { expect, test, type Browser, type Page } from "@playwright/test";
// @ts-expect-error plain Node module without type declarations
import { localAdminClient } from "../scripts/db-seed.mjs";
// @ts-expect-error plain Node module without type declarations
import { resetTwoStep } from "../scripts/admin-reset-two-step.mjs";
import { localSql } from "./support/db";
import {
  enterTwoStepCode,
  expectPath,
  freshAdminLogin,
  freshAgencyLogin,
  pageAlert,
  signIn,
} from "./support/staff";
import { stepAt, totpAtStep } from "./support/totp";

// Spec 0011 journeys at 390px: admin two step login with an authenticator app. Each journey uses
// its own fresh admin, so the setup and reset steps never touch the seeded admin.

const WRONG_CODE = "That code didn't work. Check the time on your phone and try again.";

async function newPhone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  return context.newPage();
}

/** A 6 digit code that is valid for none of the steps Supabase might accept right now. */
function wrongCode(key: string): string {
  const step = stepAt(Date.now());
  const valid = new Set([-1, 0, 1, 2].map((d) => totpAtStep(key, step + d)));
  for (let n = 0; ; n++) {
    const code = String((123456 + n * 7919) % 1_000_000).padStart(6, "0");
    if (!valid.has(code)) return code;
  }
}

function auditCount(action: string, userId: string): number {
  if (!/^[0-9a-f-]{36}$/.test(userId) || !/^[a-z_.]+$/.test(action)) throw new Error("bad input");
  const out = localSql(
    `select 'n=' || count(*) as n from public.audit_log where action = '${action}' and entity_id = '${userId}';`,
  );
  return Number(/n=(\d+)/.exec(out)?.[1] ?? NaN);
}

test("a new admin is forced through setup, then enters a code at each sign in (AC-3 to AC-9)", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const admin = await freshAdminLogin("setup");

  // Forced setup at the first sign in, from any staff page.
  await signIn(page, admin.email, admin.password);
  await expectPath(page, "/account/two-step");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set up two step sign in");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const head = await page.request.get("/account/two-step");
  expect(head.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByText(/Scan this with an authenticator app/)).toBeVisible();
  await expect(
    page.getByRole("img", { name: "QR code to add this account to your authenticator app" }),
  ).toHaveAttribute("src", /^data:image\/svg\+xml;charset=utf-8,%3C/);
  const key = (await page.getByTestId("two-step-key").textContent())!.trim();
  expect(key).toMatch(/^[A-Z2-7]{16,}=*$/);
  await page.goto("/admin/bookings");
  await expectPath(page, "/account/two-step");
  // A reload starts a fresh setup (the pending one is removed first).
  const freshKey = (await page.getByTestId("two-step-key").textContent())!.trim();
  expect(freshKey).not.toBe(key);

  // AC-5: format checked before any call, then a wrong code refused.
  const field = page.getByLabel("6 digit code");
  const submit = page.getByRole("button", { name: "Continue" });
  await expect(submit).toBeEnabled();
  await field.fill("12a45");
  await submit.click();
  await expect(page.getByText("Enter the 6 digit code from your authenticator app.")).toBeVisible();
  await field.fill(wrongCode(freshKey));
  await submit.click();
  await expect(pageAlert(page)).toHaveText(WRONG_CODE);
  await expectPath(page, "/account/two-step");

  // AC-3: the right code records the setup once, then offers recovery codes (spec 0023 AC-8)
  // before the admin area.
  await enterTwoStepCode(page, freshKey);
  await expectPath(page, "/account/recovery-codes");
  await expect.poll(() => auditCount("staff.two_step_enrolled", admin.userId)).toBe(1);
  await page.getByRole("button", { name: "Show my recovery codes" }).click();
  await expect(page.getByTestId("recovery-codes").locator("li")).toHaveCount(10);
  await expect(page.getByTestId("recovery-codes").locator("li").first()).toHaveText(
    /^[a-z0-9]{5}-[a-z0-9]{5}$/,
  );
  expect(auditCount("staff.recovery_codes_created", admin.userId)).toBe(1);
  await page.getByRole("link", { name: "I saved them, continue" }).click();
  await expectPath(page, "/admin");
  // AC-6: the session stays aal2 (no code again) after a reload.
  await page.reload();
  await expectPath(page, "/admin");
  await page.goto("/account/two-step");
  await expectPath(page, "/admin");
  expect(auditCount("staff.two_step_enrolled", admin.userId)).toBe(1);

  // AC-4: a second sign in (another browser) asks only for the code.
  const second = await newPhone(browser);
  await signIn(second, admin.email, admin.password, "en", { passwordOnly: true });
  await expectPath(second, "/account/two-step");
  await expect(second.getByRole("heading", { level: 1 })).toHaveText("Enter your code");
  await expect(second.getByTestId("two-step-key")).toHaveCount(0);
  await enterTwoStepCode(second, freshKey);
  // Admin dashboard phase 1 (#69): the code leads to the Overview, then on to Agencies.
  await expectPath(second, "/admin");
  await second.goto("/admin/agencies");
  await expect(second.getByRole("button", { name: "Create agency" })).toBeEnabled();

  // AC-2, AC-10: a password only session is refused by admin pages and by admin server actions.
  const passwordOnly = await newPhone(browser);
  await signIn(passwordOnly, admin.email, admin.password, "en", { passwordOnly: true });
  await expectPath(passwordOnly, "/account/two-step");
  await passwordOnly.goto("/admin/agencies");
  await expectPath(passwordOnly, "/account/two-step");
  // The second phone keeps its loaded admin form but now sends the password only session.
  const aal1Cookies = (await passwordOnly.context().cookies()).filter((c) =>
    c.name.startsWith("sb-"),
  );
  expect(aal1Cookies.length).toBeGreaterThan(0);
  await second.context().clearCookies({ name: /^sb-/ });
  await second.context().addCookies(aal1Cookies);
  await second
    .getByLabel("Name", { exact: true })
    .fill(`E2E aal1 agency ${admin.userId.slice(0, 8)}`);
  await second.getByRole("button", { name: "Create agency" }).click();
  await expect(pageAlert(second)).toHaveText("Enter the code from your authenticator app first.");

  // AC-8: the owner reset removes the authenticator, ends the sessions, then audits.
  const reset = await resetTwoStep(localAdminClient(), admin.email);
  expect(reset).toMatchObject({ userId: admin.userId, factors: 1 });
  expect(reset.sessions).toBeGreaterThanOrEqual(3);
  expect(auditCount("staff.two_step_reset", admin.userId)).toBe(1);
  // G2 review C1: the first phone's aal2 token is still unexpired, but its session is gone, so admin
  // pages send it back to sign in at once.
  await page.goto("/admin/agencies");
  await expectPath(page, "/login");
  const afterReset = await newPhone(browser);
  await signIn(afterReset, admin.email, admin.password);
  await expectPath(afterReset, "/account/two-step");
  await expect(afterReset.getByRole("heading", { level: 1 })).toHaveText("Set up two step sign in");
  // The admin's two step page is English only (spec 0023 keeps /ar for agencies).
  await afterReset.goto("/ar/account/two-step");
  await expect(afterReset).toHaveURL(/^https?:\/\/[^/]+\/account\/two-step(?:[?#].*)?$/);
});

test("an agency reaches the two step page only by choice, in its own language (spec 0023 AC-7)", async ({
  page,
}) => {
  const agency = await freshAgencyLogin("twostep");
  await signIn(page, agency.email, agency.password, "ar");
  await expectPath(page, "/ar/portal");
  await page.goto("/ar/account/two-step");
  await expectPath(page, "/ar/account/two-step");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("إعداد التحقق بخطوتين");
  // "Not now" goes back without turning anything on.
  await page.getByRole("link", { name: "ليس الآن" }).click();
  await expectPath(page, "/ar/account/password");

  const anonymous = await page.context().browser()!.newPage();
  await anonymous.goto("/ar/account/two-step");
  await expectPath(anonymous, "/ar/login");
});
