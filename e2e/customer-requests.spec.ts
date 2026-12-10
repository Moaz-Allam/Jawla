import { expect, test, type Page } from "@playwright/test";
import {
  fillDetails,
  outboxEmail,
  payAndOpenProvider,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, pageAlert, seeded, signIn, unique } from "./support/staff";
import { freshPage, signInWithCode } from "./support/tourists";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0019 at 390px on `next start`, with the fake provider and the email outbox: a tourist asks to
// cancel from the booking page (checkout cookie, then the email link in Arabic); the team gets an
// alert without personal data; an admin finds the open request, confirms one by cancelling for the
// tourist (the request closes as confirmed) and declines another with a note the tourist then sees.
// Then a signed in tourist's checkout: the account email read only, the details saved after the first
// booking and filled read only (name, nationality) or editable (phone) the next time, and Settings.

const LINK = /https?:\/\/\S+\/bookings\/BK-\w{6}\/open\?token=[\w-]+/;

async function paidBooking(page: Page, slug: string, seats: number): Promise<string> {
  const reference = await reserve(page, slug, { adults: 1, seats });
  await fillDetails(page, ["Mona Adel"]);
  await payAndOpenProvider(page);
  await providerAction(page, "Pay");
  await expectPath(page, `/bookings/${reference}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  return reference;
}

test("a tourist asks to cancel; an admin confirms one request and declines another (spec 0019 AC-12 to AC-15)", async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);

  const agency = await freshAgencyLogin("requests");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "requests");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  // AC-13: the card on the booking page (opened here by the checkout cookie): the refund that applies
  // now, a reason, and support. An empty reason is refused; the sent reason is never shown back.
  const visitor = await visitorPage(browser);
  const first = await paidBooking(visitor, trip.slug, 10);
  const card = visitor.getByRole("region", { name: "Cancel this booking" });
  await expect(card).toContainText(/a full refund of EGP\s?1,500/);
  await expect(card.getByRole("link", { name: "Contact support" })).toBeVisible();
  await card.getByRole("button", { name: "Request cancellation" }).click();
  await expect(
    card.getByText("Write a reason of 1 to 500 characters in your own words."),
  ).toBeVisible();
  await card.getByLabel("Why do you want to cancel?").fill("My flight moved to <b>Friday</b>.");
  await card.getByRole("button", { name: "Request cancellation" }).click();
  await expect(card.getByText(/^Cancellation requested on .+\. We're reviewing it\.$/)).toBeVisible(
    {
      timeout: 20_000,
    },
  );
  await expect(card.getByRole("button", { name: "Request cancellation" })).toHaveCount(0);
  await expect(visitor.locator("main")).not.toContainText("Friday");
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);
  await expect(pageAlert(visitor)).toHaveCount(0);

  // AC-15: one alert to the team with the admin link, and nothing personal (not even the reason).
  const alert = await outboxEmail(first, "alert");
  expect(alert.to).toBe("ops@leal.local");
  expect(alert.subject).toBe(`Action needed: ${first} cancellation requested`);
  expect(alert.text).toMatch(new RegExp(`/admin/bookings/${first}`));
  expect(`${alert.subject}\n${alert.text}\n${alert.html}`).not.toMatch(
    /Mona|mona@example|Friday|flight/i,
  );

  // AC-14: the admin list shows the open request; the booking shows its reason (escaped, rule 11),
  // and the cancel panel opens for the tourist with that reason filled in.
  await page.goto("/admin/bookings");
  const open = page.getByRole("region", { name: "Open cancellation requests" });
  await open.getByRole("link", { name: first }).click();
  await expectPath(page, `/admin/bookings/${first}`);
  const requests = page.getByRole("region", { name: "Cancellation requests" });
  await expect(requests).toContainText("Open");
  await expect(requests).toContainText("From the booking link");
  await expect(requests.getByText("My flight moved to <b>Friday</b>.")).toBeVisible();
  const cancel = page.getByRole("region", { name: "Cancel booking" });
  await expect(cancel.getByLabel("Who is cancelling")).toHaveValue("customer");
  await expect(cancel.getByLabel("Reason (internal)")).toHaveValue(
    "My flight moved to <b>Friday</b>.",
  );
  await expect(cancel.getByRole("status")).toContainText("Outcome: full refund of EGP");
  await cancel.getByRole("button", { name: "Cancel booking" }).click();
  await page
    .getByRole("dialog", { name: `Cancel ${first}?` })
    .getByRole("button", { name: "Yes, cancel it" })
    .click();
  await expect(cancel.getByText("Booking cancelled. Refund requested.")).toBeVisible({
    timeout: 20_000,
  });
  // The database closed the request as confirmed in the same transaction (AC-12).
  await page.reload();
  await expect(requests).toContainText("Confirmed");
  await page.goto("/admin/bookings");
  await expect(page.getByRole("link", { name: first })).toHaveCount(0);

  // The tourist's page now says cancelled, with no request card.
  await visitor.reload();
  await expect(visitor.getByRole("heading", { level: 1 })).not.toHaveText("Booking confirmed");
  await expect(visitor.getByRole("region", { name: "Cancel this booking" })).toHaveCount(0);

  // A second booking (the cancel gave the seat back), asked from the email link in a fresh browser,
  // in Arabic (the view cookie).
  const second = await paidBooking(visitor, trip.slug, 10);
  const link = new URL((await outboxEmail(second, "confirmation")).text.match(LINK)![0]);
  const reader = await visitorPage(browser);
  await reader.goto(link.pathname + link.search);
  await expectPath(reader, `/bookings/${second}`);
  expect((await reader.goto(`/ar/bookings/${second}`))?.status()).toBe(200);
  await expect(reader.locator("html")).toHaveAttribute("dir", "rtl");
  const cardAr = reader.getByRole("region", { name: "إلغاء هذا الحجز" });
  await cardAr.getByLabel("لماذا تريد الإلغاء؟").fill("تغيّرت خططي.");
  await cardAr.getByRole("button", { name: "طلب الإلغاء" }).click();
  await expect(cardAr.getByText(/نحن نراجع طلبك/)).toBeVisible({ timeout: 20_000 });
  expect(await overflowX(reader)).toBeLessThanOrEqual(0);

  // The admin declines it with a note; the tourist sees the note and may ask again.
  await page.goto(`/admin/bookings/${second}`);
  const secondRequests = page.getByRole("region", { name: "Cancellation requests" });
  await expect(secondRequests.getByText("تغيّرت خططي.")).toBeVisible();
  const note =
    "The agency has already confirmed your seats. Message us on WhatsApp to talk it over.";
  await secondRequests.getByLabel("Note to the tourist").fill(note);
  await secondRequests.getByRole("button", { name: "Decline request" }).click();
  await expect(secondRequests.getByText("Request declined.")).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(secondRequests).toContainText("Declined");

  await reader.reload();
  await expect(cardAr.getByText("لم نتمكن من إلغاء هذا الحجز:")).toBeVisible();
  await expect(cardAr.getByText(note)).toBeVisible();
  await expect(cardAr.getByRole("button", { name: "طلب الإلغاء" })).toBeVisible();
  await expect(pageAlert(reader)).toHaveCount(0);

  await visitor.context().close();
  await reader.context().close();
});

test("a signed in tourist books with the account email, and the next checkout fills the saved details (spec 0019 AC-9 to AC-11)", async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const email = `e2e-details-${unique()}@example.com`;

  const agency = await freshAgencyLogin("details");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "details");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  const tourist = await freshPage(browser);
  await tourist.goto("/sign-in");
  await signInWithCode(tourist, email, 1, "en");

  // AC-10, first booking: the email is the account's and read only; the rest is typed.
  const firstReference = await reserve(tourist, trip.slug, { adults: 1, seats: 10 });
  const form = tourist.locator("#checkout-form");
  await expect(form.locator('[name="email"]')).toHaveValue(email);
  await expect(form.locator('[name="email"]')).not.toBeEditable();
  await expect(
    form.getByText("Your account email. This booking will show in My bookings."),
  ).toBeVisible();
  await expect(form.locator('[name="traveler-0"]')).toBeEditable();
  await form.locator('[name="traveler-0"]').fill("Mona Adel");
  await form.locator('[name="phone"]').fill("+20 100 123 4567");
  await form.locator('[name="nationality"]').selectOption("EG");
  await payAndOpenProvider(tourist);
  await providerAction(tourist, "Pay");
  await expectPath(tourist, `/bookings/${firstReference}`);
  expect((await outboxEmail(firstReference, "confirmation")).to).toBe(email);

  // The next checkout: name and nationality from the account and read only, the phone filled and
  // still the tourist's to change, and a way to Settings.
  const secondReference = await reserve(tourist, trip.slug, { adults: 1, seats: 9 });
  await expect(form.locator('[name="traveler-0"]')).toHaveValue("Mona Adel");
  await expect(form.locator('[name="traveler-0"]')).not.toBeEditable();
  await expect(form.getByLabel("Nationality")).toHaveValue("Egypt");
  await expect(form.getByLabel("Nationality")).not.toBeEditable();
  await expect(form.locator('[name="phone"]')).toHaveValue("+201001234567");
  await expect(form.locator('[name="phone"]')).toBeEditable();
  await expect(form.getByRole("link", { name: "Settings" }).first()).toHaveAttribute(
    "href",
    "/account",
  );
  await form.locator('[name="phone"]').fill("+44 7700 900123");
  await payAndOpenProvider(tourist);
  await providerAction(tourist, "Pay");
  await expectPath(tourist, `/bookings/${secondReference}`);
  expect((await outboxEmail(secondReference, "confirmation")).to).toBe(email);

  // AC-11: Settings shows the saved details (the latest phone) and saves a change.
  await tourist.goto("/account");
  const details = tourist
    .locator("section")
    .filter({ has: tourist.getByRole("heading", { name: "Your details" }) });
  await expect(details.getByLabel("Full name")).toHaveValue("Mona Adel");
  await expect(details.getByLabel("Phone or WhatsApp")).toHaveValue("+447700900123");
  await expect(details.getByLabel("Nationality")).toHaveValue("EG");
  await details.getByLabel("Phone or WhatsApp").fill("0100");
  await details.getByRole("button", { name: "Save details" }).click();
  await expect(
    details.getByText(
      "Enter the number with + and the country code, for example +20 100 123 4567.",
    ),
  ).toBeVisible();
  await details.getByLabel("Full name").fill("Mona A. Adel");
  await details.getByLabel("Phone or WhatsApp").fill("+20 100 765 4321");
  await details.getByRole("button", { name: "Save details" }).click();
  await expect(details.getByText("Your details are saved.")).toBeVisible({ timeout: 20_000 });
  await tourist.reload();
  await expect(details.getByLabel("Full name")).toHaveValue("Mona A. Adel");
  expect(await overflowX(tourist)).toBeLessThanOrEqual(0);
  await expect(pageAlert(tourist)).toHaveCount(0);

  await tourist.context().close();
});
