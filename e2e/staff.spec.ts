import { expect, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, pageAlert, seeded, signIn, unique } from "./support/staff";

// Spec 0002 journeys at 390px, against a real local Supabase (scripts/e2e.mjs). Journeys that change
// data create their own agency, so they run in parallel safely.

test("admin signs in and lands on the English admin area (AC-1, AC-14, AC-17)", async ({
  page,
}) => {
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // Admin dashboard plan: the admin home is the Overview, with the grouped menu.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Key numbers" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Admin" })).toContainText("Audit log");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("a wrong password shows one generic message (AC-2)", async ({ page }) => {
  await signIn(page, seeded.admin.email, "definitely-not-the-password");
  await expect(pageAlert(page)).toHaveText(
    "That email and password don't match. Check both and try again.",
  );
  await signIn(page, `nobody-${unique()}@leal.local`, "definitely-not-the-password");
  await expect(pageAlert(page)).toHaveText(
    "That email and password don't match. Check both and try again.",
  );
});

test("agency first sign in: temporary password, forced change, then the portal (AC-5, AC-6, AC-8, AC-14)", async ({
  page,
  browser,
}) => {
  const id = unique();
  const agencyName = `E2E First ${id}`;
  const email = `e2e-first-${id}@leal.local`;

  // The admin creates the agency (slug prefilled from the name) and its login.
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  await page.goto("/admin/agencies");
  // Submit buttons stay disabled until React hydrates; type only after that, so the slug prefill runs.
  await expect(page.getByRole("button", { name: "Create agency" })).toBeEnabled();
  await page.getByLabel("Name", { exact: true }).fill(agencyName);
  await expect(page.getByLabel("Web address")).toHaveValue(`e2e-first-${id}`);
  await page.getByRole("button", { name: "Create agency" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(agencyName);

  await page.getByRole("link", { name: "Create its login" }).click();
  await expect(page.getByLabel("Agency", { exact: true })).toHaveValue(/.+/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Display name").fill("First Staff");
  await page.getByRole("button", { name: "Create login" }).click();
  const shown = page.locator("[data-ph-mask] code");
  await expect(shown).toHaveText(/^[a-zA-Z2-9]{16}$/);
  const temporaryPassword = (await shown.textContent())!;
  await expect(page.locator("[data-ph-mask]").first()).toHaveClass(/ph-no-capture/);

  // The agency signs in from the Arabic page and must replace the temporary password first.
  const agency = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await signIn(agency, email, temporaryPassword, "ar");
  await expectPath(agency, "/ar/account/password");
  await agency.goto("/ar/portal");
  await expectPath(agency, "/ar/account/password");

  await agency.locator('input[name="currentPassword"]').fill(temporaryPassword);
  await agency.locator('input[name="newPassword"]').fill(temporaryPassword);
  await agency.getByRole("button", { name: "حفظ كلمة المرور الجديدة" }).click();
  await expect(agency.locator("#field-newPassword-error")).toContainText("كلمة مرور مختلفة");

  await agency.locator('input[name="currentPassword"]').fill(temporaryPassword);
  await agency.locator('input[name="newPassword"]').fill(`my own passphrase ${id}`);
  await agency.getByRole("button", { name: "حفظ كلمة المرور الجديدة" }).click();
  // Spec 0028 (#75): a new agency says where to be paid before the rest of the portal opens.
  await expectPath(agency, "/ar/portal/payout");
  await expect(agency.getByRole("heading", { level: 1 })).toHaveText("أخبرنا أين نحوّل مستحقاتك");
  const payout = agency.locator("form", { has: agency.locator('input[name="accountAgain"]') });
  await payout.locator('input[name="method"][value="vodafone_cash"]').check();
  await payout.locator('input[name="account"]').fill("01000000000");
  await payout.locator('input[name="accountAgain"]').fill("01000000000");
  await payout.locator('input[name="accountName"]').fill(agencyName);
  await payout.locator('input[name="currentPassword"]').fill(`my own passphrase ${id}`);
  await payout.locator('button[type="submit"]').click();
  await expect(payout.getByRole("status")).toBeVisible();
  await agency.goto("/ar/portal");
  await expectPath(agency, "/ar/portal");
  await expect(agency.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(agency.locator("header")).toContainText(agencyName);
  await expect(agency.getByRole("heading", { level: 1 })).toHaveText("مرحبًا، First Staff");
});

test("disabling an agency cuts its signed in user off and blocks sign in (AC-9)", async ({
  page,
  browser,
}) => {
  const login = await freshAgencyLogin("disable");

  const agency = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await signIn(agency, login.email, login.password);
  await expectPath(agency, "/portal");

  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  await page.goto(`/admin/agencies/${login.agencyId}`);
  await page.getByLabel("Reason (required)").fill("E2E: suspended");
  // Scoped: the Verification section (slice 08b) has checkboxes too.
  await page.getByRole("region", { name: "Access", exact: true }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Disable agency" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agency disabled" })).toBeVisible();

  // The agency's very next request gets nothing.
  await agency.reload();
  await expectPath(agency, "/access-disabled");
  await expect(agency.getByRole("heading", { level: 1 })).toHaveText("Access disabled");

  // Signing out and in again is refused by Supabase Auth (the ban).
  await agency.getByRole("button", { name: "Sign out" }).click();
  await expectPath(agency, "/login");
  await signIn(agency, login.email, login.password);
  await expect(pageAlert(agency)).toContainText("Access to this account is disabled");

  // Exactly one audit entry for the disable.
  await page.goto("/admin/audit?entityType=agency");
  await expect(
    page.getByRole("row").filter({ hasText: login.name }).filter({ hasText: "agency.disabled" }),
  ).toHaveCount(1);
});

test("the Arabic portal shows the Arabic agency name, right to left, without overflow (AC-14)", async ({
  page,
}) => {
  await signIn(page, seeded.agency.email, seeded.agency.password(), "ar");
  await expectPath(page, "/ar/portal");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("header")).toContainText(seeded.agency.nameAr);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("each role is sent to its own area, anonymous visitors to the login page (AC-1, AC-4, AC-14)", async ({
  page,
  browser,
}) => {
  const anonymous = await (await browser.newContext()).newPage();
  await anonymous.goto("/portal");
  await expectPath(anonymous, "/login");
  await anonymous.goto("/ar/portal");
  await expectPath(anonymous, "/ar/login");
  await anonymous.goto("/ar/admin/staff");
  await expectPath(anonymous, "/login");

  await signIn(page, seeded.agency.email, seeded.agency.password());
  await expectPath(page, "/portal");
  await page.goto("/admin/staff");
  await expectPath(page, "/portal");

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, seeded.admin.email, seeded.admin.password());
  // Admin dashboard phase 1 (#69): admins land on the Overview.
  await expectPath(admin, "/admin");
  await expect(admin.getByRole("heading", { level: 1 })).toHaveText("Overview");
  await admin.goto("/portal");
  await expectPath(admin, "/admin");
  await expect(admin.getByRole("heading", { level: 1 })).toHaveText("Overview");
});
