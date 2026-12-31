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
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, pageAlert, seeded, signIn, unique } from "./support/staff";
import {
  accountMenu,
  codeOf,
  copy,
  enterCode,
  freshPage,
  nthSignInEmail,
  requestCode,
  signInEmails,
  signInWithCode,
  skipPassword,
} from "./support/tourists";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0012 at 390px on `next start`, against the local Supabase, with the email outbox: a tourist
// books without an account, then signs in (on `/sign-in` since spec 0016) with the emailed code
// (English) or link (Arabic, once only), sees only bookings made with their own confirmed email in the
// My bookings states, views one, and signs out from the account menu; staff and tourist sessions
// never cross; the limits answer.

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** A tourist signed in with the emailed code (English), for the session split checks. */
async function signedInTourist(browser: Browser, email: string): Promise<Page> {
  const page = await freshPage(browser);
  await page.goto("/sign-in");
  await requestCode(page, email, "en");
  await enterCode(page, codeOf(await nthSignInEmail(email, 1)), "en");
  await skipPassword(page, "en");
  await expectPath(page, "/bookings");
  await expect(accountMenu(page, "en")).toBeVisible({ timeout: 20_000 });
  return page;
}

function userId(email: string): string {
  if (!/^[a-z0-9.@-]+$/.test(email)) throw new Error("Unexpected email.");
  const out = localSql(`select id as row from auth.users where email = '${email}';`);
  const match = /"row":\s*"([0-9a-f-]{36})"/.exec(out);
  if (!match) throw new Error("No user id returned.");
  return match[1]!;
}

function deletionAudits(id: string): { entries: number; tourist: number; empty: number } {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Unexpected id.");
  const out = localSql(
    `select json_build_object('entries', count(*), 'tourist', count(*) filter (where actor_role = 'tourist' and actor_user_id = '${id}'), 'empty', count(*) filter (where old_value is null and new_value is null)) as row from public.audit_log where action = 'tourist.account_deleted' and entity_id = '${id}';`,
  );
  const match = /"row":\s*(\{[^}]*\})/.exec(out);
  if (!match) throw new Error("No count returned.");
  return JSON.parse(match[1]!);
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

test("a tourist signs in with the code, sees only their own bookings, views one, and signs out; in Arabic the email holds only the code and the old link address points to it (AC-1, AC-2, AC-4 to AC-8, AC-12, AC-13, AC-15, spec 0021)", async ({
  page,
  browser,
}) => {
  test.setTimeout(420_000);
  const id = unique();
  const typed = `E2E.Tourist.${id}@Example.com`;
  const emailA = typed.toLowerCase();
  const emailB = `e2e-tourist-b-${id}@example.com`;

  const agency = await freshAgencyLogin("tour");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  const trip = await createDraft(page, agency.name, "tour");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  // AC-1: booking needs no account. A pays for one booking and leaves a second one open at payment.
  const visitor = await visitorPage(browser);
  const confirmed = await reserve(visitor, trip.slug, { adults: 1, seats: 10 });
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

  const open = await reserve(visitor, trip.slug, { adults: 1, seats: 9 });
  await fillDetails(visitor, ["Mona Adel"]);
  await visitor.locator('#checkout-form [name="email"]').fill(typed);
  await payAndOpenProvider(visitor);

  // AC-2, AC-5: a fresh browser signs in with the code, typed with a space and in any case. Spec
  // 0016 AC-4: signed out, My bookings (the confirmation email's link) leads to sign in.
  const tourist = await freshPage(browser);
  await tourist.goto("/bookings");
  await expectPath(tourist, "/sign-in");
  await expect(tourist).toHaveURL(/\?next=%2Fbookings$/);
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
  await skipPassword(tourist, "en");

  // AC-7: the list; the open booking is not in a My bookings state. Spec 0016 AC-2, AC-4: the
  // confirmed email is in the account menu, not on the page.
  const main = tourist.locator("main");
  await expectPath(tourist, "/bookings");
  await expect(accountMenu(tourist, "en")).toBeVisible({ timeout: 20_000 });
  await expect(main).not.toContainText(emailA);
  await expect(main.getByRole("button", { name: copy.en.signOut })).toHaveCount(0);
  await accountMenu(tourist, "en").click();
  await expect(tourist.getByRole("banner").locator("[data-ph-mask]")).toHaveText(emailA);
  await tourist.keyboard.press("Escape");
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

  // AC-12, spec 0016 AC-2: sign out (in the menu) ends the session and leaves My bookings for home;
  // the booking is a 404 again without a token.
  await tourist.goto("/bookings");
  await accountMenu(tourist, "en").click();
  await tourist.getByRole("banner").getByRole("button", { name: copy.en.signOut }).click();
  await expectPath(tourist, "/");
  await expect(tourist.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
  await expectOneEvent("tourist_signed_out", { distinct_id: touristId });
  expect((await tourist.goto(`/bookings/${confirmed}`))?.status()).toBe(404);

  // Spec 0016 AC-9: deleting the account (from Settings) keeps the booking. Its page still opens with
  // its own access, one audit entry without the email records it, and a new account with the same
  // email shows the booking again.
  const deleter = await freshPage(browser);
  await deleter.goto("/account");
  await expectPath(deleter, "/sign-in");
  await signInWithCode(deleter, emailA, 2, "en");
  await expectPath(deleter, "/account");
  const deletedId = userId(emailA);
  await deleter.getByRole("button", { name: "Delete account" }).click();
  const confirmDelete = deleter.getByRole("dialog", { name: "Delete your account?" });
  await expect(confirmDelete).toContainText(
    "The link in each booking email still opens its booking.",
  );
  await confirmDelete.getByRole("button", { name: "Delete my account" }).click();
  await expectPath(deleter, "/sign-in");
  await expect(
    deleter.getByRole("status").filter({ hasText: "Your account was deleted." }),
  ).toBeVisible();
  await expect(accountMenu(deleter, "en")).toHaveCount(0);
  expect(authUsers(emailA)).toEqual({ users: 0, tourists: 0 });
  expect(deletionAudits(deletedId)).toEqual({ entries: 1, tourist: 1, empty: 1 });
  await visitor.goto(`/bookings/${confirmed}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  await deleter.goto("/bookings");
  await signInWithCode(deleter, emailA, 3, "en");
  await expectPath(deleter, "/bookings");
  await expect(deleter.locator("main").getByRole("listitem").first()).toContainText(confirmed);
  expect(authUsers(emailA)).toEqual({ users: 1, tourists: 1 });

  // Spec 0021 in Arabic: the sign in email holds the code only (no link someone could send you);
  // B signs in with it and sees none of A's bookings.
  const requester = await freshPage(browser);
  await requester.goto("/ar/bookings");
  await requestCode(requester, emailB, "ar");
  const emailToB = await nthSignInEmail(emailB, 1);
  expect(emailToB.subject).toBe("رمز تسجيل الدخول إلى Leal");
  for (const body of [emailToB.text, emailToB.html]) {
    expect(body).not.toContain("/bookings/sign-in");
    expect(body).not.toContain("token=");
  }
  await enterCode(requester, codeOf(emailToB), "ar");
  await skipPassword(requester, "ar");
  await expectPath(requester, "/ar/bookings");
  await expect(accountMenu(requester, "ar")).toBeVisible({ timeout: 20_000 });
  await expect(
    requester.locator("main").getByText("لا توجد حجوزات لهذا البريد بعد.", { exact: false }),
  ).toBeVisible();
  expect((await requester.goto(`/ar/bookings/${confirmed}`))?.status()).toBe(404);

  // The old link address (links sent before spec 0021) signs no one in and points to the code; an
  // old link's token never leaves in a Referer header.
  const again = await freshPage(browser);
  const oldLink = await again.goto("/ar/bookings/sign-in?token=pkce_0123456789abcdef0123");
  expect(oldLink?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(again.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await expect(again.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(again.locator("main").getByRole("status")).toHaveText(
    "لم تعد رسائل تسجيل الدخول تحتوي على رابط. اكتب الرمز الموجود في الرسالة في الصفحة التي طلبته منها، أو اطلب رمزًا جديدًا.",
  );
  await expect(again.locator("main").getByRole("button")).toHaveCount(0);
  await again.locator("main").getByRole("link", { name: "الانتقال إلى تسجيل الدخول" }).click();
  await expectPath(again, "/ar/sign-in");
  await expect(accountMenu(again, "ar")).toHaveCount(0);

  // AC-2: a code typed in Arabic Indic digits works.
  await again.goto("/ar/bookings");
  await requestCode(again, emailB, "ar");
  const second = codeOf(await nthSignInEmail(emailB, 2));
  await enterCode(
    again,
    second.replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)]!),
    "ar",
  );
  await skipPassword(again, "ar");
  await expectPath(again, "/ar/bookings");
  await expect(accountMenu(again, "ar")).toBeVisible({ timeout: 20_000 });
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
  await expectPath(page, "/admin");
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
