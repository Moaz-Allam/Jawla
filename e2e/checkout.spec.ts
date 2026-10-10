import { expect, test } from "@playwright/test";
import { expireHold } from "./support/db";
import { expectPath, freshAgencyLogin, pageAlert, seeded, signIn } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
  visitorAddress,
} from "./support/trips";

// Spec 0004 slice 04 at 390px on `next start`, against the local Supabase, with Cloudflare's always
// passing Turnstile test keys: brief test 1 (a hold of 2 leaves 8 of 10 seats) in English, brief test
// 3 (an abandoned hold of 3 returns its seats with no job) in Arabic, and the checkout page opening
// only in the browser that made the hold.

const PHONE = { width: 390, height: 844 };

test("a tourist holds seats, enters details, and an abandoned hold returns its seats (spec 0004 AC-11, AC-13 to AC-16, brief tests 1 and 3)", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);

  const agency = await freshAgencyLogin("checkout");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "checkout");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 10);

  const visitorContext = await browser.newContext({
    viewport: PHONE,
    extraHTTPHeaders: visitorAddress(),
  });
  const visitor = await visitorContext.newPage();

  // Brief test 1: 10 seats, a hold of 2 adults leaves 8.
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(200);
  const dates = visitor.getByRole("group", { name: "Choose a date" });
  await dates.getByRole("button", { name: /10 seats available/ }).click();
  await visitor.getByRole("button", { name: "More Adults" }).click();
  const reserve = visitor.locator("#dates").getByRole("button", { name: "Reserve Now" });
  // AC-11: enabled once the Turnstile widget produced a token.
  await expect(reserve).toBeEnabled({ timeout: 20_000 });
  await reserve.click();

  await expectPath(visitor, /\/checkout\/BK-[0-9A-HJKMNP-TV-Z]{6}$/);
  const reference = new URL(visitor.url()).pathname.split("/").pop() ?? "";
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Enter your details");
  await expect(visitor.getByRole("timer")).toContainText(/Seats held for (09|10):\d\d/);
  await expect(visitor.getByText(`Reservation ${reference}`, { exact: true })).toBeVisible();
  await visitor.getByText("Show order summary").click();
  await expect(visitor.getByText("2 adults").first()).toBeVisible();
  await expect(visitor.getByText(/EGP\s3,000/).first()).toBeVisible();
  await expect(visitor.getByText("By paying you accept the cancellation policy.")).toBeVisible();
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // AC-15: every wrong field is marked at once, then valid details save.
  const form = visitor.locator("#checkout-form");
  await form.getByRole("button", { name: "Save details" }).click();
  await expect(form.getByText("Enter the full name.").first()).toBeVisible();
  await expect(form.getByText("Enter a valid email address.")).toBeVisible();
  await expect(form.getByText("Choose a nationality.")).toBeVisible();
  await form.getByLabel("Full name").fill("Mona Adel");
  await form.getByLabel("Email").fill("Mona@Example.com");
  await form.getByLabel("Phone or WhatsApp").fill("+20 100 123 4567");
  await form.getByLabel("Nationality").selectOption("EG");
  await form.getByLabel("Traveler 2, adult").fill("Karim Adel");
  await form.getByRole("button", { name: "Save details" }).click();
  await expect(
    form.getByRole("status").filter({ hasText: "Details saved. Payment opens soon." }),
  ).toBeVisible();

  await visitor.goto(`/trips/${trip.slug}`);
  await expect(dates.getByRole("button", { name: /8 seats available/ })).toBeVisible();

  // AC-14: the checkout page opens only in the browser that made the hold.
  const stranger = await browser.newContext({ viewport: PHONE });
  expect((await (await stranger.newPage()).goto(`/checkout/${reference}`))?.status()).toBe(404);
  await stranger.close();

  // Brief test 3 in Arabic: hold 3 more, let the 10 minutes pass, and the 3 seats come back.
  expect((await visitor.goto(`/ar/trips/${trip.slug}`))?.status()).toBe(200);
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  const datesAr = visitor.getByRole("group", { name: "اختر موعدًا" });
  await datesAr.getByRole("button", { name: /8 مقاعد متاحة/ }).click();
  await visitor.getByRole("button", { name: "زيادة البالغون" }).click();
  await visitor.getByRole("button", { name: "زيادة البالغون" }).click();
  const reserveAr = visitor.locator("#dates").getByRole("button", { name: "احجز الآن" });
  await expect(reserveAr).toBeEnabled({ timeout: 20_000 });
  await reserveAr.click();
  await expectPath(visitor, /\/ar\/checkout\/BK-[0-9A-HJKMNP-TV-Z]{6}$/);
  const second = new URL(visitor.url()).pathname.split("/").pop() ?? "";
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("أدخل بياناتك");
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  await visitor.goto(`/ar/trips/${trip.slug}`);
  await expect(datesAr.getByRole("button", { name: /5 مقاعد متاحة/ })).toBeVisible();

  expireHold(second);
  await visitor.goto(`/ar/checkout/${second}`);
  await expect(
    visitor.getByText("انتهت مدة حجز مقاعدك. يُرجى التحقق من التوفر مرة أخرى."),
  ).toBeVisible();
  await visitor.goto(`/ar/trips/${trip.slug}`);
  await expect(datesAr.getByRole("button", { name: /8 مقاعد متاحة/ })).toBeVisible();
  await expect(pageAlert(visitor)).toHaveCount(0);

  await visitorContext.close();
});
