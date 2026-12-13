import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { localSql } from "./support/db";
import {
  enterTwoStepCode,
  expectPath,
  freshAgencyLogin,
  pageAlert,
  signIn,
  submitStaffLogin,
} from "./support/staff";
import { msUntilNextStep, totp } from "./support/totp";
import { visitorAddress } from "./support/trips";

// Spec 0023 journeys at 390px: show password, the lock (per email and address), forgot and reset password, two
// step sign in for agencies with recovery codes, the new device email, and signing out other
// sessions. Each journey uses its own fresh agency login.

const OUTBOX = ".outbox";
type OutboxEmail = { kind: string; to: string; subject: string; html: string; text: string };

function outboxTo(to: string, kind: string): OutboxEmail[] {
  let files: string[];
  try {
    files = readdirSync(OUTBOX).filter((file) => file.endsWith(".json"));
  } catch {
    return [];
  }
  return files
    .map((file) => JSON.parse(readFileSync(join(OUTBOX, file), "utf8")) as OutboxEmail)
    .filter((email) => email.to === to && email.kind === kind);
}

function auditCount(action: string, userId: string): number {
  if (!/^[0-9a-f-]{36}$/.test(userId) || !/^[a-z_.]+$/.test(action)) throw new Error("bad input");
  const out = localSql(
    `select 'n=' || count(*) as n from public.audit_log where action = '${action}' and entity_id = '${userId}';`,
  );
  return Number(/n=(\d+)/.exec(out)?.[1] ?? NaN);
}

async function newPhone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: visitorAddress(),
  });
  return context.newPage();
}

async function submitLogin(page: Page, email: string, password: string) {
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await submitStaffLogin(page);
}

/** "Save new password" once the security check (Turnstile) has given its token. */
async function saveNewPassword(page: Page) {
  const save = page.getByRole("button", { name: "احفظ كلمة المرور الجديدة" });
  await expect(save).toBeEnabled({ timeout: 20_000 });
  await save.click();
}

/** The lock counts in fixed 15 minute windows: never start a lock journey right before one ends. */
async function awayFromWindowEdge(page: Page) {
  const windowMs = 15 * 60_000;
  const left = windowMs - (Date.now() % windowMs);
  if (left < 120_000) await page.waitForTimeout(left + 2_000);
}

test("the password can be shown, and the sign in page links to a reset (AC-1, AC-4)", async ({
  page,
}) => {
  await page.goto("/ar/login");
  const password = page.locator('input[name="password"]');
  await password.fill("a passphrase");
  await expect(password).toHaveAttribute("type", "password");
  const toggle = page.getByRole("button", { name: "إظهار كلمة المرور" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("link", { name: "نسيت كلمة المرور؟" }).click();
  await expectPath(page, "/ar/login/forgot");
});

test("five wrong passwords pause sign in for that email from that network and send one email (AC-3)", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const agency = await freshAgencyLogin("lock");
  const page = await newPhone(browser);
  await awayFromWindowEdge(page);
  await page.goto("/login");
  for (let attempt = 1; attempt <= 4; attempt++) {
    await submitLogin(page, agency.email, `wrong-${attempt}-passphrase`);
    await expect(pageAlert(page)).toHaveText(
      "That email and password don't match. Check both and try again.",
    );
  }
  await submitLogin(page, agency.email, "wrong-5-passphrase");
  await expect(pageAlert(page)).toContainText("Too many wrong passwords for this email.");
  // The right password is refused too from that network while the email is paused.
  await submitLogin(page, agency.email, agency.password);
  await expect(pageAlert(page)).toContainText("Too many wrong passwords for this email.");
  await expectPath(page, "/login");
  await expect.poll(() => outboxTo(agency.email, "staff_locked").length).toBe(1);
  // Wrong passwords from elsewhere never lock the staff member out of their own network.
  const own = await newPhone(browser);
  await signIn(own, agency.email, agency.password);
  await expectPath(own, "/portal");
});

test("forgot password sends a link that sets a new password and never signs in (AC-4 to AC-6)", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const agency = await freshAgencyLogin("reset");
  const page = await newPhone(browser);
  await page.goto("/ar/login/forgot");
  await page.locator('input[name="email"]').fill(agency.email);
  const send = page.getByRole("button", { name: "أرسل رابط إعادة التعيين" });
  await expect(send).toBeEnabled({ timeout: 20_000 });
  await send.click();
  await expect(page.getByRole("status")).toBeVisible();

  // The same answer for an email with no account, and nothing is sent to it.
  const nobody = await newPhone(browser);
  await nobody.goto("/login/forgot");
  const nobodyEmail = `nobody-${Date.now()}@leal.local`;
  await nobody.locator('input[name="email"]').fill(nobodyEmail);
  const sendNobody = nobody.getByRole("button", { name: "Send reset link" });
  await expect(sendNobody).toBeEnabled({ timeout: 20_000 });
  await sendNobody.click();
  await expect(nobody.getByRole("status")).toContainText(
    "If this email belongs to a staff account",
  );

  await expect.poll(() => outboxTo(agency.email, "staff_password_reset").length).toBe(1);
  const email = outboxTo(agency.email, "staff_password_reset")[0]!;
  const link = /https?:\/\/[^\s"]+(\/ar\/login\/reset#token=[0-9a-f]+)/.exec(email.text)?.[1];
  expect(link).toBeTruthy();

  const reset = await newPhone(browser);
  await reset.goto(link!);
  // The token leaves the address bar at once.
  await expect(reset).toHaveURL(/\/ar\/login\/reset$/);
  const newPassword = `new-${Date.now()}-passphrase`;
  await reset.locator('input[name="password"]').fill(newPassword);
  await reset.locator('input[name="confirm"]').fill(`${newPassword}x`);
  await saveNewPassword(reset);
  await expect(reset.getByText("كلمتا المرور غير متطابقتين", { exact: false })).toBeVisible();
  await reset.locator('input[name="confirm"]').fill(newPassword);
  await saveNewPassword(reset);
  await expect(reset.getByRole("status")).toBeVisible();
  // Never signed in by the reset.
  await reset.goto("/ar/portal");
  await expectPath(reset, "/ar/login");
  await expect.poll(() => auditCount("staff.password_reset", agency.userId)).toBe(1);
  await expect.poll(() => outboxTo(agency.email, "staff_security_changed").length).toBe(1);

  // The link works once.
  const again = await newPhone(browser);
  await again.goto(link!);
  await again.locator('input[name="password"]').fill(`${newPassword}2`);
  await again.locator('input[name="confirm"]').fill(`${newPassword}2`);
  await saveNewPassword(again);
  await expect(pageAlert(again)).toBeVisible();

  // The old password stops working; the new one signs in.
  const signInPage = await newPhone(browser);
  await signIn(signInPage, agency.email, agency.password);
  await expect(pageAlert(signInPage)).toBeVisible();
  await signIn(signInPage, agency.email, newPassword);
  await expectPath(signInPage, "/portal");
  // Long after its request settled, the email with no account still got nothing.
  expect(outboxTo(nobodyEmail, "staff_password_reset")).toHaveLength(0);
});

test("an agency turns on two step sign in, uses a recovery code, and turns it off (AC-7 to AC-9)", async ({
  browser,
}) => {
  // Three authenticator codes, each may wait for a new 30 second step.
  test.setTimeout(240_000);
  const agency = await freshAgencyLogin("totp");
  const page = await newPhone(browser);
  await signIn(page, agency.email, agency.password);
  await expectPath(page, "/portal");
  // No new device email at the first sign in.
  expect(outboxTo(agency.email, "staff_new_device")).toHaveLength(0);

  await page.goto("/account/password");
  await expect(page.getByTestId("two-step-status")).toHaveText(/^Off\./);
  await page.getByRole("link", { name: "Turn on" }).click();
  await expectPath(page, "/account/two-step");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set up two step sign in");
  const key = (await page.getByTestId("two-step-key").textContent())!.trim();
  await enterTwoStepCode(page, key);
  await expectPath(page, "/account/recovery-codes");
  await expect.poll(() => auditCount("staff.two_step_enrolled", agency.userId)).toBe(1);
  await page.getByRole("button", { name: "Show my recovery codes" }).click();
  const codes = page.getByTestId("recovery-codes").locator("li");
  await expect(codes).toHaveCount(10);
  const recovery = (await codes.first().textContent())!.trim();
  await page.getByRole("link", { name: "I saved them, continue" }).click();
  await expectPath(page, "/portal");
  await page.goto("/account/password");
  await expect(page.getByTestId("two-step-status")).toHaveText(/^On\./);
  await expect(page.getByText("You have 10 recovery codes left.")).toBeVisible();

  // A second device asks for the code, and its sign in sends the new device email.
  const second = await newPhone(browser);
  await signIn(second, agency.email, agency.password);
  await expectPath(second, "/account/two-step");
  await expect(second.getByRole("heading", { level: 1 })).toHaveText("Enter your code");
  await second.goto("/portal");
  await expectPath(second, "/account/two-step");
  await expect.poll(() => outboxTo(agency.email, "staff_new_device").length).toBe(1);
  // Exactly one: the first sign in (well before) sent none.
  await second.waitForTimeout(1_000);
  expect(outboxTo(agency.email, "staff_new_device")).toHaveLength(1);

  // A recovery code instead of the authenticator: a wrong one is refused, the right one turns two
  // step sign in off and says so.
  await second.getByRole("button", { name: "Use a recovery code instead" }).click();
  await second.getByLabel("Recovery code").fill("aaaaa-bbbbb");
  await second.getByRole("button", { name: "Use recovery code" }).click();
  await expect(
    second.getByText("That recovery code didn't work. Check it, or use another one."),
  ).toBeVisible();
  await second.getByLabel("Recovery code").fill(recovery);
  await second.getByRole("button", { name: "Use recovery code" }).click();
  await expectPath(second, "/account/password");
  await expect(second.getByText(/You used a recovery code/)).toBeVisible();
  await expect(second.getByTestId("two-step-status")).toHaveText(/^Off\./);
  expect(auditCount("staff.recovery_code_used", agency.userId)).toBe(1);

  // Turn it on again, skip the codes, then turn it off.
  await second.getByRole("link", { name: "Turn on" }).click();
  const secondKey = (await second.getByTestId("two-step-key").textContent())!.trim();
  await enterTwoStepCode(second, secondKey);
  await expectPath(second, "/account/recovery-codes");
  await second.getByRole("link", { name: "Do this later" }).click();
  await expectPath(second, "/portal");
  await second.goto("/account/password");
  // Turning it off takes a code from the authenticator (spec 0023 follow up): a wrong one is
  // refused and keeps it on; the next step's code (never the one setup just used) turns it off.
  const offCode = second.getByLabel("Code from your authenticator app");
  const offButton = second.getByRole("button", { name: "Turn off" });
  await expect(offButton).toBeEnabled();
  await offCode.fill(totp(secondKey) === "000000" ? "111111" : "000000");
  await offButton.click();
  await expect(
    second.getByText("That code didn't work. Check the time on your phone"),
  ).toBeVisible();
  expect(auditCount("staff.two_step_disabled", agency.userId)).toBe(0);
  await second.waitForTimeout(msUntilNextStep() + 300);
  await offCode.fill(totp(secondKey));
  await offButton.click();
  await expect(second.getByText("Two step sign in is off.")).toBeVisible();
  await expect.poll(() => auditCount("staff.two_step_disabled", agency.userId)).toBe(1);
  // Each change emailed the login: turned on (twice), a recovery code used, turned off. The first
  // recovery codes after setup send nothing more.
  await expect.poll(() => outboxTo(agency.email, "staff_security_changed").length).toBe(4);
  await second.reload();
  await expect(second.getByTestId("two-step-status")).toHaveText(/^Off\./);
});

test("sign out of all other sessions (AC-10)", async ({ browser }) => {
  const agency = await freshAgencyLogin("sessions");
  const first = await newPhone(browser);
  await signIn(first, agency.email, agency.password, "ar");
  await expectPath(first, "/ar/portal");
  const second = await newPhone(browser);
  await signIn(second, agency.email, agency.password, "ar");
  await expectPath(second, "/ar/portal");
  await second.goto("/ar/account/password");
  await second.getByRole("button", { name: "سجّل الخروج من كل الجلسات الأخرى" }).click();
  await expect(
    second.getByRole("status").filter({ hasText: "تم تسجيل الخروج من جلسة أخرى واحدة." }),
  ).toBeVisible();
  await expect.poll(() => auditCount("staff.other_sessions_ended", agency.userId)).toBe(1);
  // This device stays signed in; the other one is signed out.
  await second.goto("/ar/portal");
  await expectPath(second, "/ar/portal");
  await first.goto("/ar/portal");
  await expectPath(first, "/ar/login");
});
