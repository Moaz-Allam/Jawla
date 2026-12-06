import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, type Browser, type Page, test } from "@playwright/test";
import {
  capturedEvents,
  expectNoPersonalData,
  expectOneEvent,
  posthogDistinctId,
} from "./support/analytics";
import { localSql } from "./support/db";
import {
  fillDetails,
  outboxEmail,
  payAndOpenProvider,
  PHONE,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, pageAlert, seeded, signIn, unique } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
  visitorAddress,
} from "./support/trips";

// Spec 0012 at 390px on `next start`, against the local Supabase, with the email outbox: a tourist
// books without an account, then signs in to My bookings with the emailed code (English) or link
// (Arabic, once only), sees only bookings made with their own confirmed email in the My bookings
// states, views one, and signs out; staff and tourist sessions never cross; the limits answer.

const OUTBOX = ".outbox";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

type SignInEmail = { to: string; subject: string; text: string; html: string; kind: string };

function signInEmails(to: string): SignInEmail[] {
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
async function nthSignInEmail(to: string, count: number): Promise<SignInEmail> {
  await expect
    .poll(() => signInEmails(to).length, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(count);
  return signInEmails(to)[count - 1]!;
}

function codeOf(email: SignInEmail): string {
  const code = /^(\d{8})$/m.exec(email.text)?.[1];
  if (!code) throw new Error("No 8 digit code in the sign in email.");
  return code;
}

/** The email's sign in link, as a path on the app under test (the email names the app's origin). */
function linkOf(email: SignInEmail): string {
  const link = /https?:\/\/\S+\/bookings\/sign-in\?token=[\w-]+/.exec(email.text)?.[0];
  if (!link) throw new Error("No sign in link in the sign in email.");
  const url = new URL(link);
  return url.pathname + url.search;
}

const copy = {
  en: {
    path: "/bookings",
    send: "Send code",
    signIn: "Sign in",
    sent: "If this email can be used, we sent a code. It works for 10 minutes.",
    signedIn: "Signed in as",
    signOut: "Sign out",
    newCode: "Send a new code",
    otherEmail: "Use a different email",
  },
  ar: {
    path: "/ar/bookings",
    send: "أرسل الرمز",
    signIn: "تسجيل الدخول",
    sent: "إن كان هذا البريد صالحًا للاستخدام فقد أرسلنا رمزًا. يعمل لمدة 10 دقائق.",
    signedIn: "مسجّل الدخول باسم",
    signOut: "تسجيل الخروج",
    newCode: "أرسل رمزًا جديدًا",
    otherEmail: "استخدم بريدًا إلكترونيًا آخر",
  },
} as const;

/** A fresh phone sized browser with its own address (the sign in limits count per address). */
async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: PHONE, extraHTTPHeaders: visitorAddress() });
  return context.newPage();
}

/** "Send code" for `email` from the email step; waits for Turnstile, then the generic answer. */
async function requestCode(page: Page, email: string, locale: "en" | "ar") {
  const main = page.locator("main");
  await main.locator('input[name="email"]').fill(email);
  const send = main.getByRole("button", { name: copy[locale].send, exact: true });
  await expect(send).toBeEnabled({ timeout: 20_000 });
  await send.click();
  await expect(main.getByRole("status").filter({ hasText: copy[locale].sent })).toBeVisible();
}

async function enterCode(page: Page, code: string, locale: "en" | "ar") {
  const main = page.locator("main");
  await main.locator('input[name="code"]').fill(code);
  await main.getByRole("button", { name: copy[locale].signIn, exact: true }).click();
}

/** A tourist signed in with the emailed code (English), for the session split checks. */
async function signedInTourist(browser: Browser, email: string): Promise<Page> {
  const page = await freshPage(browser);
  await page.goto("/bookings");
  await requestCode(page, email, "en");
  await enterCode(page, codeOf(await nthSignInEmail(email, 1)), "en");
  await expect(page.locator("main").getByText(copy.en.signedIn)).toBeVisible({ timeout: 20_000 });
  return page;
}

function authUsers(email: string): { users: number; tourists: number } {
  if (!/^[a-z0-9.@-]+$/.test(email)) throw new Error("Unexpected email.");
  const out = localSql(
    `select json_build_object('users', count(*), 'tourists', count(*) filter (where raw_app_meta_data ->> 'account' = 'tourist')) as row from auth.users where email = '${email}';`,
  );
  const match = /"row":\s*(\{[^}]*\})/.exec(out);
  if (!match) throw new Error("No count returned.");
  return JSON.parse(match[1]!);
}

test("a tourist signs in with the code, sees only their own bookings, views one, and signs out; the link works once, in Arabic (AC-1, AC-2, AC-4 to AC-8, AC-12, AC-13, AC-15)", async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const id = unique();
  const typed = `E2E.Tourist.${id}@Example.com`;
  const emailA = typed.toLowerCase();
  const emailB = `e2e-tourist-b-${id}@example.com`;

  const agency = await freshAgencyLogin("tour");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "tour");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  // AC-1: booking needs no account. A pays for one booking and leaves a second one open at payment.
  const visitor = await visitorPage(browser);
  const confirmed = await reserve(visitor, trip.slug, {
    adults: 1,
    seatsLabel: /10 seats available/,
  });
  await fillDetails(visitor, ["Mona Adel"]);
  await visitor.locator('#checkout-form [name="email"]').fill(typed);
  await payAndOpenProvider(visitor);
  await providerAction(visitor, "Pay");
  await expectPath(visitor, `/bookings/${confirmed}`);
  // AC-13: the booking page and the confirmation email point to My bookings.
  await expect(
    visitor.locator("main").getByRole("link", { name: "See all your bookings" }),
  ).toHaveAttribute("href", "/bookings");
  const confirmation = await outboxEmail(confirmed, "confirmation");
  expect(confirmation.to).toBe(emailA);
  expect(confirmation.text).toMatch(
    /See all your bookings any time: sign in with this email at https?:\/\/\S+\/bookings(?:\s|$)/,
  );

  const open = await reserve(visitor, trip.slug, { adults: 1, seatsLabel: /9 seats available/ });
  await fillDetails(visitor, ["Mona Adel"]);
  await visitor.locator('#checkout-form [name="email"]').fill(typed);
  await payAndOpenProvider(visitor);

  // AC-2, AC-5: a fresh browser signs in with the code, typed with a space and in any case.
  const tourist = await freshPage(browser);
  await tourist.goto("/");
  await tourist.getByRole("link", { name: "My bookings" }).first().click();
  await expectPath(tourist, "/bookings");
  await expect(tourist.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const touristId = await posthogDistinctId(tourist);
  await requestCode(tourist, `  ${typed} `, "en");
  const emailToA = await nthSignInEmail(emailA, 1);
  expect(emailToA.subject).toBe("Your Leal sign in code");
  expect(emailToA.text).not.toContain(confirmed);
  const code = codeOf(emailToA);

  await enterCode(tourist, code === "12345678" ? "87654321" : "12345678", "en");
  await expect(tourist.locator("#field-code-error")).toHaveText(
    "That code is wrong or has expired. Request a new one.",
  );
  await enterCode(tourist, `${code.slice(0, 4)} ${code.slice(4)}`, "en");

  // AC-7: the list, with the confirmed email; the open booking is not in a My bookings state.
  const main = tourist.locator("main");
  await expect(main.getByText(copy.en.signedIn)).toBeVisible({ timeout: 20_000 });
  await expect(main.locator("[data-ph-mask]").first()).toHaveText(emailA);
  const rows = main.getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(confirmed);
  await expect(rows.first()).toContainText("Confirmed");
  await expect(rows.first()).toContainText(trip.title);
  await expect(main).not.toContainText(open);
  expect(await overflowX(tourist)).toBeLessThanOrEqual(0);

  // AC-15: events without personal data.
  await expectOneEvent("tourist_code_requested", { distinct_id: touristId, locale: "en" });
  await expectOneEvent("tourist_signed_in", { distinct_id: touristId, method: "code" });
  await expectOneEvent("my_bookings_viewed", { distinct_id: touristId, count: "1" });

  // AC-8: view only access to the confirmed booking; the open one is a 404 even for its email.
  await rows.first().getByRole("link").click();
  await expectPath(tourist, `/bookings/${confirmed}`);
  await expect(tourist.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  await expect(tourist.locator("main")).not.toContainText(/mona adel|\+20 ?100|1001234567/i);
  expect((await tourist.goto(`/bookings/${open}`))?.status()).toBe(404);

  // AC-12: sign out ends the session; the booking is a 404 again without a token.
  await tourist.goto("/bookings");
  await main.getByRole("button", { name: copy.en.signOut }).click();
  await expect(main.getByRole("button", { name: copy.en.send })).toBeVisible();
  await expectOneEvent("tourist_signed_out", { distinct_id: touristId });
  expect((await tourist.goto(`/bookings/${confirmed}`))?.status()).toBe(404);

  // AC-6 in Arabic: B's link signs in once, on the button only; B sees none of A's bookings.
  const requester = await freshPage(browser);
  await requester.goto("/ar/bookings");
  await requestCode(requester, emailB, "ar");
  const emailToB = await nthSignInEmail(emailB, 1);
  expect(emailToB.subject).toBe("رمز تسجيل الدخول إلى Leal");
  const link = linkOf(emailToB);
  expect(link).toMatch(/^\/ar\/bookings\/sign-in\?token=[\w-]+$/);

  const viaLink = await freshPage(browser);
  const linkPage = await viaLink.goto(link);
  // AC-6: the link's token never leaves in a Referer header, from the header or the page's own tag.
  expect(linkPage?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(viaLink.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await expect(viaLink.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await viaLink.locator("main").getByRole("button", { name: copy.ar.signIn }).click();
  await expectPath(viaLink, "/ar/bookings");
  await expect(viaLink.locator("main").getByText(copy.ar.signedIn)).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    viaLink.locator("main").getByText("لا توجد حجوزات لهذا البريد بعد.", { exact: false }),
  ).toBeVisible();
  expect((await viaLink.goto(`/ar/bookings/${confirmed}`))?.status()).toBe(404);

  const again = await freshPage(browser);
  await again.goto(link);
  await again.locator("main").getByRole("button", { name: copy.ar.signIn }).click();
  await expect(
    again.locator("main").getByText("انتهت صلاحية هذا الرابط أو سبق استخدامه."),
  ).toBeVisible();
  await expect(
    again.locator("main").getByRole("link", { name: "العودة إلى حجوزاتي" }),
  ).toBeVisible();

  // AC-2: a code typed in Arabic Indic digits works.
  await again.goto("/ar/bookings");
  await requestCode(again, emailB, "ar");
  const second = codeOf(await nthSignInEmail(emailB, 2));
  await enterCode(
    again,
    second.replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)]!),
    "ar",
  );
  await expect(again.locator("main").getByText(copy.ar.signedIn)).toBeVisible({ timeout: 20_000 });
  await expect(pageAlert(again)).toHaveCount(0);

  expectNoPersonalData(
    (await capturedEvents()).filter((item) => item.properties.distinct_id === touristId),
    ["Mona", "1001234567", id],
  );
});

test("staff and tourist sessions never cross; staff emails get nothing; a tourist email cannot become staff (AC-3, AC-10, AC-11)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const id = unique();

  // AC-3: a staff email gets the same answer and nothing else: no email, no tourist user.
  const agency = await freshAgencyLogin("split");
  const anonymous = await freshPage(browser);
  await anonymous.goto("/bookings");
  await requestCode(anonymous, agency.email, "en");
  await anonymous.waitForTimeout(3_000);
  expect(signInEmails(agency.email)).toHaveLength(0);
  expect(authUsers(agency.email)).toEqual({ users: 1, tourists: 0 });

  // AC-10: a tourist session lands on My bookings from every staff page.
  const touristEmail = `e2e-tourist-split-${id}@example.com`;
  const tourist = await signedInTourist(browser, touristEmail);
  expect(authUsers(touristEmail)).toEqual({ users: 1, tourists: 1 });
  for (const path of ["/admin", "/portal", "/staff", "/account/two-step", "/access-disabled"]) {
    await tourist.goto(path);
    await expectPath(tourist, "/bookings");
  }
  await tourist.goto("/ar/portal");
  await expectPath(tourist, "/ar/bookings");

  // AC-10: a staff session never uses the tourist pages.
  const staff = await freshPage(browser);
  await signIn(staff, agency.email, agency.password);
  await expectPath(staff, "/portal");
  await staff.goto("/bookings");
  await expectPath(staff, "/portal");
  await staff.goto("/ar/bookings/sign-in?token=aaaaaaaaaaaaaaaaaaaaaaaa");
  await expectPath(staff, "/ar/portal");

  // AC-11: the admin cannot make the tourist's email a staff login.
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  await page.goto("/admin/staff");
  await expect(page.getByRole("button", { name: "Create login" })).toBeEnabled();
  await page.getByLabel("Account type").selectOption("admin");
  await page.getByLabel("Email").fill(touristEmail);
  await page.getByLabel("Display name").fill("Not Staff");
  await page.getByRole("button", { name: "Create login" }).click();
  await expect(page.locator("#field-email-error")).toHaveText(
    "This email already has a tourist account.",
  );
  expect(authUsers(touristEmail)).toEqual({ users: 1, tourists: 1 });
});

test("sign in requests are limited per email and per address (AC-9)", async ({ browser }) => {
  test.setTimeout(120_000);
  const id = unique();
  const first = `e2e-tourist-limit-${id}@example.com`;
  const second = `e2e-tourist-limit2-${id}@example.com`;
  const page = await freshPage(browser);
  const main = page.locator("main");
  const limited = /^Too many attempts\. Please try again in \d+ minutes?\.$/;
  const newCode = main.getByRole("button", { name: copy.en.newCode });

  await page.goto("/bookings");
  await requestCode(page, first, "en");
  for (let i = 2; i <= 3; i++) {
    await expect(newCode).toBeEnabled({ timeout: 20_000 });
    await newCode.click();
    await expect(main.getByRole("status").filter({ hasText: copy.en.sent })).toBeVisible();
  }
  // The fourth request for one email.
  await expect(newCode).toBeEnabled({ timeout: 20_000 });
  await newCode.click();
  await expect(pageAlert(page)).toHaveText(limited);

  // A fifth request from this address, for another email, still goes; the sixth does not.
  await main.getByRole("button", { name: copy.en.otherEmail }).click();
  await requestCode(page, second, "en");
  await expect(newCode).toBeEnabled({ timeout: 20_000 });
  await newCode.click();
  await expect(pageAlert(page)).toHaveText(limited);
});
