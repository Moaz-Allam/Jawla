import { expect, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, signIn, unique } from "./support/staff";
import { accountMenu, freshPage, nthSignInEmail, signInWithCode } from "./support/tourists";
import { overflowX } from "./support/trips";

// Spec 0016 on `next start`, against the local Supabase, with the email outbox: "Sign in" in the
// header comes back to the page; the account menu (email, My bookings, Match marked Soon, Settings,
// Sign out); Settings keeps the currency and the email language on the account; a fresh browser
// gets both; sign out returns to the page; sign out everywhere asks first. Staff never reach any of
// it. Deleting an account is in tourist-accounts.spec.ts, next to a real booking.

const LISTING = "/trips?sort=price_asc";

test("sign in comes back to the page; the menu, Settings, saved currency and email language, and sign out everywhere (spec 0016 AC-1 to AC-8)", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const email = `e2e-settings-${unique()}@example.com`;

  // AC-1, AC-3: "Sign in" replaces "Find a trip" and carries the page; the code brings it back.
  const phone = await freshPage(browser);
  await phone.goto(LISTING);
  const banner = phone.getByRole("banner");
  await expect(banner.getByRole("link", { name: /Find a trip/ })).toHaveCount(0);
  await banner.getByRole("link", { name: "Sign in" }).click();
  await expectPath(phone, "/sign-in");
  await expect(phone.getByRole("heading", { level: 1 })).toHaveText("Sign in or create an account");
  await expect(phone.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await signInWithCode(phone, email, 1, "en");
  await expect(phone).toHaveURL(/\/trips\?sort=price_asc$/);

  // AC-2: the menu, in order, with the email masked and Match out of reach.
  const menuButton = accountMenu(phone, "en");
  await menuButton.click();
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  const menu = phone.locator("[popover]:popover-open");
  await expect(menu.locator("[data-ph-mask]")).toHaveText(email);
  await expect(menu.getByRole("link", { name: "My bookings" })).toHaveAttribute(
    "href",
    "/bookings",
  );
  await expect(menu.locator('[aria-disabled="true"]')).toContainText("Match");
  await expect(menu.locator('[aria-disabled="true"]')).toContainText("Soon");
  await expect(menu.getByRole("link", { name: /Match/ })).toHaveCount(0);
  expect(await overflowX(phone)).toBeLessThanOrEqual(0);
  await phone.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");

  // AC-5: Settings, with the email read only.
  await menuButton.click();
  await menu.getByRole("link", { name: "Settings" }).click();
  await expectPath(phone, "/account");
  await expect(phone.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const main = phone.locator("main");
  await expect(main).toContainText(email);
  await expect(main).toContainText(
    "Your bookings are matched to this email, so it can't be changed.",
  );

  // AC-7: the currency chosen in the window is kept on the account.
  await main.getByRole("button", { name: /Currency: EGP/ }).click();
  const window = phone.getByRole("dialog", { name: "Choose a currency" });
  await window.getByRole("button", { name: /^Japanese Yen/ }).click();
  await expectPath(phone, "/account");
  await expect(main).toContainText("Japanese Yen");

  // AC-5, AC-6: Arabic as the email language.
  await main.getByLabel("العربية").check();
  await main.getByRole("button", { name: "Save", exact: true }).click();
  await expect(main.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // AC-6, AC-7: a fresh browser signs in from an English page: the code email is in Arabic, and the
  // saved currency becomes this browser's.
  const laptop = await freshPage(browser, { width: 1280, height: 800 });
  await laptop.goto("/sign-in");
  await signInWithCode(laptop, email, 2, "en");
  expect((await nthSignInEmail(email, 2)).subject).toBe("رمز تسجيل الدخول إلى Leal");
  await expectPath(laptop, "/bookings");
  await expect(laptop.getByRole("banner").getByLabel(/Currency: JPY/)).toBeVisible();

  // AC-4: My bookings has no email card and no Sign out button.
  await expect(laptop.locator("main")).not.toContainText(email);
  await expect(laptop.locator("main").getByRole("button", { name: "Sign out" })).toHaveCount(0);

  // AC-2: Sign out in the menu returns to the page it was pressed on.
  await laptop.goto(LISTING);
  await accountMenu(laptop, "en").click();
  await laptop.locator("[popover]:popover-open").getByRole("button", { name: "Sign out" }).click();
  await expect(laptop.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(laptop).toHaveURL(/\/trips\?sort=price_asc$/);

  // AC-8: sign out everywhere asks first (Cancel keeps the session), then ends it and says so.
  await phone.goto("/account");
  await main.getByRole("button", { name: "Sign out everywhere" }).click();
  const confirm = phone.getByRole("dialog", { name: "Sign out on all devices?" });
  await expect(confirm).toContainText("within an hour");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await main.getByRole("button", { name: "Sign out everywhere" }).click();
  await confirm.getByRole("button", { name: "Sign out everywhere" }).click();
  await expectPath(phone, "/sign-in");
  await expect(
    phone.getByRole("status").filter({ hasText: "You're signed out on all devices." }),
  ).toBeVisible();
  await phone.goto("/account");
  await expectPath(phone, "/sign-in");
});

test("a staff session sees Staff area and never reaches sign in or Settings (spec 0016 AC-1, AC-3, AC-5)", async ({
  page,
}) => {
  const agency = await freshAgencyLogin("menu");
  await signIn(page, agency.email, agency.password);
  await expectPath(page, "/portal");
  await page.goto("/trips");
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("link", { name: "Staff area" })).toHaveAttribute("href", "/staff");
  await expect(banner.getByRole("button", { name: "Account menu" })).toHaveCount(0);
  for (const path of ["/account", "/sign-in", "/ar/account"]) {
    await page.goto(path);
    await expectPath(page, /\/portal$/);
  }
});
