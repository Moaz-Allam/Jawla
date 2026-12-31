import { expect, type Page, test } from "@playwright/test";
import { localSql, resetSignInEmailCap } from "./support/db";
import {
  expectSeats,
  outboxFor,
  payAndOpenProvider,
  providerAction,
  reserve,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn, unique } from "./support/staff";
import {
  accountMenu,
  codeOf,
  enterCode,
  freshPage,
  nthSignInEmail,
  signInWithCode,
  openCodeSteps,
  requestCode,
  signInWithPassword,
  skipPassword,
} from "./support/tourists";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0029 at 390px on `next start`, against the local Supabase, with the email outbox and the fake
// payment provider (SAVED_CARDS is "on" here only; the live site keeps it off): a tourist adds,
// uses, changes, and removes an optional password; a tourist saves a card while paying, pays the next
// booking with it once, and removes it; a guest is never asked.

/** Sessions of this account in Supabase Auth (an open page keeps its token for up to an hour). */
function sessionsOf(email: string): number {
  if (!/^[a-z0-9.@-]+$/.test(email)) throw new Error("Unexpected email.");
  const out = localSql(
    `select json_build_object('n', count(*)) as row from auth.sessions s join auth.users u on u.id = s.user_id where u.email = '${email}';`,
  );
  const match = /"n":\s*(\d+)/.exec(out);
  if (!match) throw new Error("No count returned.");
  return Number(match[1]);
}

/** AC-B3: the emailed code that opens the password form in Settings; the `nth` email to this address. */
async function confirmInSettings(page: Page, email: string, nth: number) {
  const main = page.locator("main");
  const send = main.getByRole("button", { name: "Email me a code" });
  await expect(send).toBeEnabled({ timeout: 20_000 });
  await send.click();
  await main.locator('input[name="code"]').fill(codeOf(await nthSignInEmail(email, nth)));
  await main.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(main.locator('input[name="newPassword"]')).toBeVisible();
}

/**
 * The checkout form the first time a signed in tourist books: the email is the account's own. The
 * next booking starts with these details filled in (spec 0016), so there is nothing to type.
 */
async function fillSignedIn(page: Page) {
  const form = page.locator("#checkout-form");
  await expect(form.locator('[name="email"]')).not.toBeEditable();
  await form.locator('[name="traveler-0"]').fill("Mona Adel");
  await form.locator('[name="phone"]').fill("+20 100 123 4567");
  await form.locator('[name="nationality"]').selectOption("EG");
}

// These journeys send 5 sign in emails; the total cap is 20 an hour for the whole run.
test.beforeEach(resetSignInEmailCap);
test.afterEach(resetSignInEmailCap);

const FIRST = "a quiet morning in Dahab";
const SECOND = "two camels by the sea";
const WRONG = "That email and password don't match, or the account has no password yet.";

test("a tourist adds a password with a code, signs in with it, changes it, and removes it (AC-B1 to AC-B7)", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const email = `e2e-password-${unique()}@example.com`;

  // The code signs in, and counts as "just confirmed" in Settings.
  const phone = await freshPage(browser);
  await phone.goto("/account");
  await signInWithCode(phone, email, 1, "en");
  await expectPath(phone, "/account");
  const main = phone.locator("main");
  const newPassword = main.locator('input[name="newPassword"]');
  const repeat = main.locator('input[name="confirmPassword"]');
  const add = main.getByRole("button", { name: "Add password" });
  await expect(add).toBeEnabled({ timeout: 20_000 });

  // AC-B4: too short, then two that differ; nothing is saved.
  await newPassword.fill("too short");
  await repeat.fill("too short");
  await add.click();
  await expect(main.getByText("Use at least 12 characters", { exact: false })).toBeVisible();
  await newPassword.fill(FIRST);
  await repeat.fill(`${FIRST}!`);
  await add.click();
  await expect(main.getByText("The two passwords don't match.")).toBeVisible();

  // AC-B5, AC-B6: added; this browser stays signed in, with a new session.
  await newPassword.fill(FIRST);
  await repeat.fill(FIRST);
  await add.click();
  await expect(main.getByText("Your password is added.", { exact: false })).toBeVisible();
  await expect(accountMenu(phone, "en")).toBeVisible();
  expect(await overflowX(phone)).toBeLessThanOrEqual(0);
  expect(sessionsOf(email)).toBe(1);

  // AC-B1, AC-B2: a wrong password and an unknown email get the same answer; the right one signs in.
  const laptop = await freshPage(browser, { width: 1280, height: 800 });
  await laptop.goto("/account");
  await expectPath(laptop, "/sign-in");
  await signInWithPassword(laptop, email, "not the right password", "en");
  await expect(laptop.locator("#field-password-error")).toContainText(WRONG);
  await signInWithPassword(laptop, `nobody-${unique()}@example.com`, FIRST, "en");
  await expect(laptop.locator("#field-password-error")).toContainText(WRONG);
  await signInWithPassword(laptop, email, FIRST, "en");
  await expectPath(laptop, "/account");
  await expect(accountMenu(laptop, "en")).toBeVisible({ timeout: 20_000 });

  // AC-B3: signed in with the password, changing it needs a code first.
  const settings = laptop.locator("main");
  await expect(settings.locator('input[name="newPassword"]')).toHaveCount(0);
  await expect(settings.getByText("To change or remove it", { exact: false })).toBeVisible();
  await confirmInSettings(laptop, email, 2);
  await settings.locator('input[name="newPassword"]').fill(SECOND);
  await settings.locator('input[name="confirmPassword"]').fill(SECOND);
  expect(sessionsOf(email)).toBeGreaterThan(1);
  await settings.getByRole("button", { name: "Change password" }).click();
  await expect(settings.getByText("Your password is changed.")).toBeVisible();
  expect(sessionsOf(email)).toBe(1);

  // AC-B7: removed; (another code first) every session ends, the password no longer works (the code does: the next test).
  await confirmInSettings(laptop, email, 3);
  await settings.getByRole("button", { name: "Remove password" }).click();
  const dialog = laptop.getByRole("dialog", { name: "Remove your password?" });
  await dialog.getByRole("button", { name: "Remove password" }).click();
  await expectPath(laptop, "/sign-in");
  expect(sessionsOf(email)).toBe(0);
  await signInWithPassword(laptop, email, SECOND, "en");
  await expect(laptop.locator("#field-password-error")).toContainText(WRONG);
});

test("sign in page: the password form first, Sign up offers a password, Forgot password sets a new one (owner 2026-12-31)", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const email = `e2e-sign-up-${unique()}@example.com`;
  const page = await freshPage(browser);
  await page.goto("/sign-in");
  const main = page.locator("main");

  // The first view: email and password, then the two ways to the code steps.
  await expect(main.locator('input[name="password"]')).toBeVisible();
  await expect(main.getByText("Forgot password?")).toBeVisible();
  await expect(main.getByText("Don't have an account?")).toBeVisible();

  // Sign up: email and code, then an optional password, saved with Settings' own rules.
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Sign in");
  await openCodeSteps(page, "en", "signUp");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Create an account");
  await requestCode(page, email, "en");
  await enterCode(page, codeOf(await nthSignInEmail(email, 1)), "en");
  await expect(
    main.getByRole("heading", { name: "Add a password (optional)", exact: true }),
  ).toBeVisible();
  const save = main.getByRole("button", { name: "Save password" });
  await expect(save).toBeEnabled({ timeout: 20_000 });
  await main.locator('input[name="newPassword"]').fill("too short");
  await main.locator('input[name="confirmPassword"]').fill("too short");
  await save.click();
  await expect(main.getByText("Use at least 12 characters", { exact: false })).toBeVisible();
  await main.locator('input[name="newPassword"]').fill(FIRST);
  await main.locator('input[name="confirmPassword"]').fill(FIRST);
  await save.click();
  await expectPath(page, "/bookings");
  await expect(accountMenu(page, "en")).toBeVisible({ timeout: 20_000 });
  expect(await overflowX(page)).toBeLessThanOrEqual(0);

  // The new password signs in on another device.
  const laptop = await freshPage(browser, { width: 1280, height: 800 });
  await laptop.goto("/sign-in");
  await signInWithPassword(laptop, email, FIRST, "en");
  await expectPath(laptop, "/bookings");
  await expect(accountMenu(laptop, "en")).toBeVisible({ timeout: 20_000 });

  // Forgot password: a code signs in, then a new password replaces the old one.
  const other = await freshPage(browser);
  await other.goto("/sign-in");
  await openCodeSteps(other, "en", "continueWithCode");
  await requestCode(other, email, "en");
  await enterCode(other, codeOf(await nthSignInEmail(email, 2)), "en");
  const reset = other.locator("main");
  await expect(
    reset.getByRole("heading", { name: "Set a new password", exact: true }),
  ).toBeVisible();
  await reset.locator('input[name="newPassword"]').fill(SECOND);
  await reset.locator('input[name="confirmPassword"]').fill(SECOND);
  await reset.getByRole("button", { name: "Save password" }).click();
  await expectPath(other, "/bookings");
  await expect(accountMenu(other, "en")).toBeVisible({ timeout: 20_000 });

  const fresh = await freshPage(browser);
  await fresh.goto("/sign-in");
  await signInWithPassword(fresh, email, FIRST, "en");
  await expect(fresh.locator("#field-password-error")).toContainText(WRONG);
  await signInWithPassword(fresh, email, SECOND, "en");
  await expectPath(fresh, "/bookings");

  // Skipping keeps the account on codes only.
  const skipper = `e2e-skip-${unique()}@example.com`;
  const third = await freshPage(browser);
  await third.goto("/ar/sign-in");
  await openCodeSteps(third, "ar", "signUp");
  await requestCode(third, skipper, "ar");
  await enterCode(third, codeOf(await nthSignInEmail(skipper, 1)), "ar");
  await skipPassword(third, "ar");
  await expectPath(third, "/ar/bookings");
  await expect(accountMenu(third, "ar")).toBeVisible({ timeout: 20_000 });
});

test("five wrong passwords lock password sign in for that email; the code still works (AC-B2)", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const email = `e2e-lock-${unique()}@example.com`;
  const page = await freshPage(browser);
  await page.goto("/ar/sign-in");
  for (let i = 0; i < 4; i++) {
    await signInWithPassword(page, email, `wrong password ${i}`, "ar");
    await expect(page.locator('main input[name="password"]')).toHaveValue("");
    await expect(page.locator("#field-password-error")).toBeVisible();
  }
  await signInWithPassword(page, email, "wrong password 4", "ar");
  await expect(page.getByText("محاولات خاطئة كثيرة", { exact: false })).toBeVisible();
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
  await page.locator("main").getByRole("button", { name: "تابع برمز", exact: true }).click();
  await page.locator('main input[name="email"]').fill(email);
  const send = page.locator("main").getByRole("button", { name: "أرسل الرمز", exact: true });
  await expect(send).toBeEnabled({ timeout: 20_000 });
  await send.click();
  await enterCode(page, codeOf(await nthSignInEmail(email, 1)), "ar");
  await skipPassword(page, "ar");
  await expectPath(page, "/ar/bookings");
});

test("a tourist saves a card while paying, pays the next booking with it once, and removes it; a guest is never asked (AC-A2 to AC-A6)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const agency = await freshAgencyLogin("card");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  const trip = await createDraft(page, agency.name, "card");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  // A guest sees no box.
  const guest = await freshPage(browser);
  await reserve(guest, trip.slug, { adults: 1, seats: 10 });
  await expect(guest.locator("#checkout-form")).toBeVisible();
  await expect(guest.locator('input[name="saveCard"]')).toHaveCount(0);

  // Signed in: the box is there and empty. Ticked, the card is kept once the payment is paid.
  const email = `e2e-card-${unique()}@example.com`;
  const tourist = await freshPage(browser);
  await tourist.goto("/account");
  await signInWithCode(tourist, email, 1, "en");
  const main = tourist.locator("main");
  await expect(main.getByText("No saved cards.", { exact: false })).toBeVisible();
  const first = await reserve(tourist, trip.slug, { adults: 1, seats: 9 });
  await fillSignedIn(tourist);
  const box = tourist.getByLabel("Save this card for next time");
  await expect(box).not.toBeChecked();
  await box.check();
  expect(await overflowX(tourist)).toBeLessThanOrEqual(0);
  await payAndOpenProvider(tourist);
  await providerAction(tourist, "Pay");
  await expectPath(tourist, `/bookings/${first}`);
  await tourist.goto("/account");
  const cards = main.getByRole("listitem").filter({ hasText: "Visa ending in" });
  await expect(cards).toHaveCount(1);
  await expect(cards.getByText("Expires", { exact: false })).toContainText("12/30");

  // The next booking: the saved card is named at checkout and offered on the payment page. Paying
  // with it, and going back to press it again, pays once: one booking, one email, one seat.
  const second = await reserve(tourist, trip.slug, { adults: 1, seats: 8 });
  await expect(main.getByText("is offered on the payment page", { exact: false })).toBeVisible();
  const session = await payAndOpenProvider(tourist);
  await providerAction(tourist, "Pay with saved visa ending in 4242");
  await expectPath(tourist, `/bookings/${second}`);
  await tourist.goto(`/api/payments/fake/${session}`);
  await providerAction(tourist, "Pay with saved visa ending in 4242");
  await expectPath(tourist, `/bookings/${second}`);
  await expect(tourist.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  await expectSeats(tourist, trip.slug, [7]);
  expect(outboxFor(second).filter((mail) => mail.kind === "confirmation")).toHaveLength(1);

  // Removed in Settings: gone from the list, from checkout, and from the payment page.
  await tourist.goto("/account");
  await expect(cards).toHaveCount(1);
  await main.getByRole("button", { name: /^Remove Visa ending in/ }).click();
  await tourist
    .getByRole("dialog", { name: "Remove this card?" })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await expect(main.getByText("No saved cards.", { exact: false })).toBeVisible();
  await reserve(tourist, trip.slug, { adults: 1, seats: 7 });
  await expect(main.getByText("is offered on the payment page", { exact: false })).toHaveCount(0);
  await payAndOpenProvider(tourist);
  await expect(tourist.getByRole("button", { name: /^Pay with saved/ })).toHaveCount(0);
});
