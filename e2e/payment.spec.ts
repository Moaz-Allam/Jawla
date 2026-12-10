import { expect, test } from "@playwright/test";
import { expireHold } from "./support/db";
import {
  dateButtons,
  expectSeats,
  fillDetails,
  openTripDates,
  outboxEmail,
  outboxFor,
  payAndOpenProvider,
  PHONE,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, pageAlert, seeded, signIn } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0004 slice 05 at 390px on `next start`, against the local Supabase, with the fake payment
// provider (XPay shaped events signed to our real webhook route) and the email outbox: the full
// journey to a confirmed booking page and its emails in English; Back from the payment page; a
// replayed webhook; the link token's limits; then in Arabic brief test 4 (payment not completed,
// retry offered, seats back after expiry) and a late payment with the seats taken (refund).

const REFERENCE = /^BK-[0-9A-HJKMNP-TV-Z]{6}$/;

test("a tourist pays and gets the booking page and email; replays and the link token change nothing (AC-14, AC-21 to AC-23, AC-27 to AC-29, AC-36, brief test 1)", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);

  const agency = await freshAgencyLogin("pay");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "pay");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 10);

  const visitor = await visitorPage(browser);
  const reference = await reserve(visitor, trip.slug, {
    adults: 2,
    seats: 10,
  });
  expect(reference).toMatch(REFERENCE);

  // AC-15 through the Pay button: every wrong field at once, nothing leaves for the provider.
  const form = visitor.locator("#checkout-form");
  const pay = form.getByRole("button", { name: /^Pay EGP\s3,000$/ });
  await pay.click();
  await expect(form.getByText("Enter the full name.").first()).toBeVisible();
  await expect(form.getByText("Choose a nationality.")).toBeVisible();
  expect(visitor.url()).toContain(`/checkout/${reference}`);

  // AC-21: Pay saves the details and opens the provider's page for exactly the total.
  await fillDetails(visitor, ["Mona Adel", "Karim Adel"]);
  const session = await payAndOpenProvider(visitor);
  await expect(visitor.getByText(/Amount: EGP 3,000/)).toBeVisible();

  // AC-14: Back from the payment page while it is open: "Continue to payment", no form.
  await visitor.goto(`/checkout/${reference}`);
  await expect(visitor.getByRole("heading", { name: "Your payment is still open" })).toBeVisible();
  await expect(visitor.locator("#checkout-form")).toHaveCount(0);
  await visitor
    .locator("main section")
    .getByRole("link", { name: "Continue to payment" })
    .first()
    .click();
  await expectPath(visitor, `/api/payments/fake/${session}`);

  // AC-22, AC-23, AC-27: the signed webhook confirms; the return page moves on to the booking.
  await providerAction(visitor, "Pay");
  await expectPath(visitor, `/bookings/${reference}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");

  // AC-28: the booking page, without any contact detail.
  const main = visitor.locator("main");
  await expect(main.getByText(reference, { exact: true })).toBeVisible();
  await expect(main.getByText(trip.title)).toBeVisible();
  await expect(main.getByText("2 adults")).toBeVisible();
  // The total paid (the cancellation card below repeats the amount as its refund, spec 0019).
  await expect(main.getByRole("definition").filter({ hasText: /^EGP\s3,000$/ })).toBeVisible();
  await expect(main.getByRole("definition").filter({ hasText: "Dahab Lighthouse" })).toBeVisible();
  // Spec 0013 round 4, AC-19: what happens next, with the pickup and the cancellation deadline, and
  // the email line (email delivery is on in e2e) without the address.
  const next = main.getByRole("list").filter({ hasText: /be ready at/ });
  await expect(next).toContainText("Pickup: Dahab Lighthouse.");
  await expect(next).toContainText(/Free cancellation until .+, Egypt time\./);
  await expect(next).toContainText("We emailed your confirmation.");
  await expect(main.getByText("Pickup time is the departure time.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Share" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Save as PDF" })).toBeVisible();
  await expect(main).not.toContainText(/mona@example\.com|\+20 ?100|1001234567/i);
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);
  await expect(pageAlert(visitor)).toHaveCount(0);

  // Seats moved from held to confirmed: 8 of 10 left (the public count, spec 0019).
  await expectSeats(visitor, trip.slug, [8]);

  // AC-29: one confirmation email with the booking link, one ops email without personal data.
  const confirmation = await outboxEmail(reference, "confirmation");
  expect(confirmation.to).toBe("mona@example.com");
  expect(confirmation.subject).toMatch(new RegExp(`^Booking confirmed: .+ \\(${reference}\\)$`));
  const link = confirmation.text.match(
    /https?:\/\/\S+\/bookings\/BK-\w{6}\/open\?token=[\w-]+/,
  )?.[0];
  expect(link).toBeTruthy();
  // Spec 0012 AC-13 (amends AC-29): one line pointing to My bookings.
  expect(confirmation.text).toMatch(
    /See all your bookings any time: sign in with this email at https?:\/\/\S+\/bookings(?:\s|$)/,
  );
  const ops = await outboxEmail(reference, "ops");
  expect(ops.to).toBe("ops@leal.local");
  expect(ops.subject).toMatch(new RegExp(`^New booking ${reference}: `));
  expect(`${ops.subject}\n${ops.text}\n${ops.html}`).not.toMatch(
    /Mona|Karim|mona@example|1001234567/,
  );

  // AC-22: the same event delivered again changes nothing.
  await visitor.goto(`/api/payments/fake/${session}`);
  await providerAction(visitor, "Deliver the last event again");
  await expectPath(visitor, `/bookings/${reference}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  await expectSeats(visitor, trip.slug, [8]);
  expect(outboxFor(reference).filter((email) => email.kind === "confirmation")).toHaveLength(1);

  // AC-28: the link token opens the booking page anywhere, and can do nothing else. The token never
  // stays in the page address (G1 review): /open moves it into a view cookie and shows the clean page.
  const stranger = await browser.newContext({ viewport: PHONE });
  const friend = await stranger.newPage();
  const linkUrl = new URL(link!);
  const token = linkUrl.searchParams.get("token")!;
  const opened = await friend.goto(linkUrl.pathname + linkUrl.search);
  expect(opened?.status()).toBe(200);
  expect(opened?.headers()["referrer-policy"]).toBe("no-referrer");
  expect(opened?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(new URL(friend.url()).pathname).toBe(`/bookings/${reference}`);
  expect(friend.url()).not.toContain("token=");
  await expect(friend.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  // The view cookie can only view.
  expect((await friend.goto(`/checkout/${reference}`))?.status()).toBe(404);
  expect((await friend.request.get(`/api/checkout/${reference}/status`)).status()).toBe(404);
  await stranger.close();

  // Older links with the token on the page address are moved through /open first.
  const another = await browser.newContext({ viewport: PHONE });
  const reader = await another.newPage();
  expect((await reader.goto(`/bookings/${reference}?token=${token}`))?.status()).toBe(200);
  expect(reader.url()).not.toContain("token=");
  await another.close();

  // A wrong or missing token is the 404 page.
  const guesser = await browser.newContext({ viewport: PHONE });
  const probe = await guesser.newPage();
  expect((await probe.goto(`/bookings/${reference}/open?token=wrong`))?.status()).toBe(404);
  expect((await probe.goto(`/bookings/${reference}?token=wrong`))?.status()).toBe(404);
  expect((await probe.goto(`/bookings/${reference}`))?.status()).toBe(404);
  await guesser.close();

  // AC-36: the admin departure page shows the paid attempt.
  await page.goto(trip.editorUrl);
  await page.getByRole("region", { name: "Departures" }).getByRole("link").first().click();
  const row = page.getByRole("row").filter({ hasText: reference });
  await expect(row).toContainText("Confirmed");
  await expect(row).toContainText(/Paid, /);

  await visitor.context().close();
});

test("in Arabic: a payment not completed can be retried, the seats return after expiry, and a late payment for seats taken is refunded (AC-16, AC-24, AC-25, brief test 4)", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);

  const agency = await freshAgencyLogin("refund");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "refund");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 2);

  // Brief test 4: the tourist cancels on the payment page; the card was not charged; retry offered.
  const first = await visitorPage(browser);
  const reference = await reserve(first, trip.slug, { adults: 2, locale: "ar", seats: 2 });
  await expect(first.locator("html")).toHaveAttribute("dir", "rtl");
  await fillDetails(first, ["منى عادل", "كريم عادل"]);
  await payAndOpenProvider(first);
  await providerAction(first, "Cancel");
  await expectPath(first, `/ar/checkout/${reference}`);
  await expect(
    first.getByText("لم تكتمل عملية الدفع. لم يتم خصم أي مبلغ من بطاقتك."),
  ).toBeVisible();
  await expect(first.getByText("يمكنك المحاولة مرتين أخريين.")).toBeVisible();
  // Saved details come back on the retry (AC-14).
  await expect(first.locator('#checkout-form [name="traveler-1"]')).toHaveValue("كريم عادل");
  expect(await overflowX(first)).toBeLessThanOrEqual(0);

  // A second attempt; the hold then runs out before paying, and the seats return (no job).
  const late = await payAndOpenProvider(first);
  expireHold(reference);
  // With the payment still open the page never says "expired": paying late may still confirm.
  await first.goto(`/ar/checkout/${reference}`);
  await expect(first.getByText(/^لم تعد مقاعدك محجوزة\./)).toBeVisible();
  await expect(first.getByRole("heading", { name: "عملية الدفع ما زالت مفتوحة" })).toBeVisible();
  await expect(
    first.getByText("انتهت مدة حجز مقاعدك. يُرجى التحقق من التوفر مرة أخرى."),
  ).toHaveCount(0);
  const second = await visitorPage(browser);
  const other = await reserve(second, trip.slug, { adults: 2, locale: "ar", seats: 2 });
  expect(other).not.toBe(reference);

  // Q13 and AC-24: paid after the hold ended, with the seats now held by someone else: refunded.
  // No webhook arrives, so the return page must keep waiting (no "expired" bounce) until the server
  // looks the payment up at the provider (AC-27).
  await first.goto(`/api/payments/fake/${late}`);
  await providerAction(first, "Pay without webhook");
  await expectPath(first, `/ar/checkout/${reference}/return`);
  await first.waitForURL(new RegExp(`/ar/bookings/${reference}$`), { timeout: 30_000 });
  await expect(first.getByRole("heading", { level: 1 })).toHaveText("لم نتمكن من تأكيد حجزك");
  await expect(first.getByText(/استرداد كامل بقيمة .*3,000.* في الطريق إليك/)).toBeVisible();

  const refundNotice = await outboxEmail(reference, "refund");
  expect(refundNotice.subject).toContain(reference);
  expect(refundNotice.html).toContain('dir="rtl"');
  const alert = await outboxEmail(reference, "ops");
  expect(alert.subject).toBe(`Action needed: ${reference} automatic refund (seats_unavailable)`);
  expect(outboxFor(reference).some((email) => email.kind === "confirmation")).toBe(false);

  // The other tourist's hold is untouched: still 0 seats left for anyone else, and the date says
  // "Sold out" and stays off.
  await expectSeats(second, trip.slug, [0]);
  const soldOut = dateButtons(await openTripDates(second, trip.slug, "ar")).first();
  await expect(soldOut).toContainText("نفدت المقاعد");
  await expect(soldOut).toBeDisabled();

  await first.context().close();
  await second.context().close();
});
