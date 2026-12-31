import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";
import { PHONE } from "./payments";
import { visitorAddress } from "./trips";

// Tourist sign in helpers (spec 0012; the sign in page and account menu of spec 0016): the email
// outbox, the code in a sign in email, and the sign in steps, in English and Arabic.

const OUTBOX = ".outbox";

export type SignInEmail = { to: string; subject: string; text: string; html: string; kind: string };

export function signInEmails(to: string): SignInEmail[] {
  let files: string[];
  try {
    files = readdirSync(OUTBOX).filter((file) => file.endsWith(".json"));
  } catch {
    return [];
  }
  return files
    .map((file) => ({ file, mtime: statSync(join(OUTBOX, file)).mtimeMs }))
    .sort((a, b) => a.mtime - b.mtime)
    .map(({ file }) => JSON.parse(readFileSync(join(OUTBOX, file), "utf8")) as SignInEmail)
    .filter((email) => email.kind === "tourist_sign_in" && email.to === to);
}

/** Waits for the `count`th sign in email to this address (sent after the answer) and returns it. */
export async function nthSignInEmail(to: string, count: number): Promise<SignInEmail> {
  await expect
    .poll(() => signInEmails(to).length, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(count);
  return signInEmails(to)[count - 1]!;
}

export function codeOf(email: SignInEmail): string {
  const code = /^(\d{8})$/m.exec(email.text)?.[1];
  if (!code) throw new Error("No 8 digit code in the sign in email.");
  return code;
}

export const copy = {
  en: {
    send: "Send code",
    signIn: "Sign in",
    sent: "If this email can be used, we sent a code. It works for 10 minutes.",
    menu: "Account menu",
    signOut: "Sign out",
    newCode: "Send a new code",
    otherEmail: "Use a different email",
    continueWithCode: "Continue with code",
    signUp: "Sign up",
    skipPassword: "Skip for now",
    savePassword: "Save password",
  },
  ar: {
    send: "أرسل الرمز",
    signIn: "تسجيل الدخول",
    sent: "إن كان هذا البريد صالحًا للاستخدام فقد أرسلنا رمزًا. يعمل لمدة 10 دقائق.",
    menu: "قائمة الحساب",
    signOut: "تسجيل الخروج",
    newCode: "أرسل رمزًا جديدًا",
    otherEmail: "استخدم بريدًا إلكترونيًا آخر",
    continueWithCode: "تابع برمز",
    signUp: "أنشئ حسابًا",
    skipPassword: "تخطَّ الآن",
    savePassword: "احفظ كلمة المرور",
  },
} as const;

/** A fresh phone sized browser with its own address (the sign in limits count per address). */
export async function freshPage(
  browser: Browser,
  viewport: { width: number; height: number } = PHONE,
): Promise<Page> {
  const context = await browser.newContext({ viewport, extraHTTPHeaders: visitorAddress() });
  return context.newPage();
}

/**
 * Opens the code steps from the sign in page's password form (owner 2026-12-31): "Forgot password?
 * Continue with code", or `signup` for "Don't have an account? Sign up". Does nothing when the code
 * steps are already open.
 */
export async function openCodeSteps(
  page: Page,
  locale: "en" | "ar",
  via: "continueWithCode" | "signUp" = "continueWithCode",
) {
  const main = page.locator("main");
  const send = main.getByRole("button", { name: copy[locale].send, exact: true });
  const open = main.getByRole("button", { name: copy[locale][via], exact: true });
  await expect(send.or(open)).toBeVisible({ timeout: 20_000 });
  if (await send.isVisible()) return;
  await expect(open).toBeEnabled({ timeout: 20_000 });
  await open.click();
  await expect(send).toBeVisible();
}

/** "Send code" for `email` from the email step; waits for Turnstile, then the generic answer. */
export async function requestCode(page: Page, email: string, locale: "en" | "ar") {
  const main = page.locator("main");
  await openCodeSteps(page, locale);
  await main.locator('input[name="email"]').fill(email);
  const send = main.getByRole("button", { name: copy[locale].send, exact: true });
  await expect(send).toBeEnabled({ timeout: 20_000 });
  await send.click();
  await expect(main.getByRole("status").filter({ hasText: copy[locale].sent })).toBeVisible();
}

export async function enterCode(page: Page, code: string, locale: "en" | "ar") {
  const main = page.locator("main");
  await main.locator('input[name="code"]').fill(code);
  await main.getByRole("button", { name: copy[locale].signIn, exact: true }).click();
}

/**
 * After a right code on the sign in page: "Skip for now" on the optional password step (owner
 * 2026-12-31), so the page goes on to its `next`.
 */
export async function skipPassword(page: Page, locale: "en" | "ar") {
  const skip = page.locator("main").getByRole("button", { name: copy[locale].skipPassword });
  await expect(skip).toBeEnabled({ timeout: 20_000 });
  await skip.click();
}

/** Spec 0029 part B: the password form, the first view of the sign in page since 2026-12-31. */
export async function signInWithPassword(
  page: Page,
  email: string,
  password: string,
  locale: "en" | "ar",
) {
  const main = page.locator("main");
  const field = main.locator('input[name="password"]');
  await main.locator('input[name="email"]').fill(email);
  await field.fill(password);
  const submit = main.getByRole("button", { name: copy[locale].signIn, exact: true });
  await expect(submit).toBeEnabled({ timeout: 20_000 });
  await submit.click();
}

/** Spec 0016 AC-1: a tourist session shows the account menu button in the header. */
export function accountMenu(page: Page, locale: "en" | "ar") {
  return page.getByRole("banner").getByRole("button", { name: copy[locale].menu });
}

/**
 * Requests the `nth` code for `email` on the sign in page already open and enters it; the page then
 * goes to its `next` (spec 0016 AC-3).
 */
export async function signInWithCode(page: Page, email: string, nth: number, locale: "en" | "ar") {
  await requestCode(page, email, locale);
  await enterCode(page, codeOf(await nthSignInEmail(email, nth)), locale);
  await skipPassword(page, locale);
  await expect(accountMenu(page, locale)).toBeVisible({ timeout: 20_000 });
}
