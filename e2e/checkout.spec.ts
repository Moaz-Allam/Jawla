import { expect, test } from "@playwright/test";
import { expireHold } from "./support/db";
import { dateButtons, expectSeats, openTripDates } from "./support/payments";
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

  // Brief test 1: 10 seats, a hold of 2 adults leaves 8. Spec 0019 AC-5: the page shows no seat
  // count, so the numbers come from the public departures API the page itself reads.
  await expectSeats(visitor, trip.slug, [10]);
  const dates = await openTripDates(visitor, trip.slug);
  // The trip page itself (related trip cards are articles too) shows no seat counts.
  await expect(visitor.locator("article").first()).not.toContainText(/seats? (available|left)/i);
  await dateButtons(dates).first().click();
  await visitor.getByRole("button", { name: "More Adults" }).click();
  // Spec 0019 AC-8: the Reserve box holds the total for the travelers and Reserve Now.
  const reserve = visitor.locator("#dates").getByRole("button", { name: "Reserve Now" });
  // The innermost div holding the button is the box (`has` is matched inside each div).
  const box = visitor
    .locator("#dates div")
    .filter({ has: visitor.getByRole("button", { name: "Reserve Now" }) })
    .last();
  await expect(box).toContainText(/EGP\s3,000/);
  await expect(box).toContainText("for 2 travelers");
  // AC-11: enabled once the Turnstile widget produced a token.
  await expect(reserve).toBeEnabled({ timeout: 20_000 });
  await reserve.click();

  await expectPath(visitor, /\/checkout\/BK-[0-9A-HJKMNP-TV-Z]{6}$/);
  const reference = new URL(visitor.url()).pathname.split("/").pop() ?? "";
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Enter your details");
  await expect(visitor.getByRole("timer")).toContainText(/Seats held for (09|10):\d\d/);
  await expect(visitor.getByText(`Reservation ${reference}`, { exact: true })).toBeVisible();
  await expect(visitor.getByText("2 adults").first()).toBeVisible();
  await expect(visitor.getByText(/EGP\s3,000/).first()).toBeVisible();
  await expect(visitor.getByText(/By paying you accept the cancellation policy/)).toBeVisible();
  await expect(visitor.getByRole("link", { name: "Terms and conditions" })).toHaveAttribute(
    "href",
    "/terms",
  );
  await expect(visitor.getByRole("link", { name: "Privacy policy" })).toHaveAttribute(
    "href",
    "/privacy",
  );
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // AC-15: every wrong field is marked at once (paying is covered in payment.spec.ts).
  const form = visitor.locator("#checkout-form");
  await form.getByRole("button", { name: /^Pay EGP\s3,000$/ }).click();
  await expect(form.getByText("Enter the full name.").first()).toBeVisible();
  await expect(form.getByText("Enter a valid email address.")).toBeVisible();
  await expect(form.getByText("Choose a nationality.")).toBeVisible();
  await expect(form.getByLabel("Traveler 2, adult")).toBeVisible();

  await expectSeats(visitor, trip.slug, [8]);

  // AC-14: the checkout page opens only in the browser that made the hold.
  const stranger = await browser.newContext({ viewport: PHONE });
  expect((await (await stranger.newPage()).goto(`/checkout/${reference}`))?.status()).toBe(404);
  await stranger.close();

  // Brief test 3 in Arabic: hold 3 more, let the 10 minutes pass, and the 3 seats come back.
  const datesAr = await openTripDates(visitor, trip.slug, "ar");
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  // Owner 2026-12-21: the language switch keeps the 2 adults chosen in English; one more makes 3.
  await expect(visitor.getByRole("group", { name: "البالغون" }).locator("output")).toHaveText(
    /^[2٢]$/,
  );
  await dateButtons(datesAr).first().click();
  await visitor.getByRole("button", { name: "زيادة البالغون" }).click();
  const reserveAr = visitor.locator("#dates").getByRole("button", { name: "احجز الآن" });
  await expect(reserveAr).toBeEnabled({ timeout: 20_000 });
  await reserveAr.click();
  await expectPath(visitor, /\/ar\/checkout\/BK-[0-9A-HJKMNP-TV-Z]{6}$/);
  const second = new URL(visitor.url()).pathname.split("/").pop() ?? "";
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("أدخل بياناتك");
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  await expectSeats(visitor, trip.slug, [5]);

  expireHold(second);
  await visitor.goto(`/ar/checkout/${second}`);
  await expect(
    visitor.getByText("انتهت مدة حجز مقاعدك. يُرجى التحقق من التوفر مرة أخرى."),
  ).toBeVisible();
  await expectSeats(visitor, trip.slug, [8]);
  await openTripDates(visitor, trip.slug, "ar");
  await expect(pageAlert(visitor)).toHaveCount(0);

  await visitorContext.close();
});
