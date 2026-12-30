import { expect, test } from "@playwright/test";
import {
  fillDetails,
  outboxEmail,
  payAndOpenProvider,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn, unique } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0032 AC-1, AC-6, AC-8, AC-9, AC-12 at 390px: an admin creates a code; a tourist applies it at
// checkout (a wrong code first), pays the discounted total, and sees it on the booking page and in
// the confirmation email; the admin sees one use; the same email cannot pay with it again; the trip
// page never shows a crossed out price.

test("a tourist pays less with an admin's promo code, once (spec 0032)", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);

  const agency = await freshAgencyLogin("promo");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  const trip = await createDraft(page, agency.name, "promo");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 10);

  // AC-1: Admin -> Promo codes, a 20% code that works from today.
  const code = `E2E${unique().toUpperCase()}`.slice(0, 20);
  await page.goto("/admin/promo-codes");
  const create = page.locator("section").filter({ hasText: "New promo code" });
  await create.getByLabel("Label").fill("E2E launch");
  await create.getByLabel("Code", { exact: true }).fill(code.toLowerCase());
  await create.getByLabel("Percent off").fill("20");
  await create.getByRole("button", { name: "Create code" }).click();
  await expect(create.getByText("Code created.")).toBeVisible();
  await expect(page.getByRole("link", { name: code })).toBeVisible();

  // AC-8: the tourist opens "Have a promo code?", tries a wrong one, then the real one in lower case.
  const visitor = await visitorPage(browser);
  const reference = await reserve(visitor, trip.slug, { adults: 2, seats: 10 });
  const form = visitor.locator("#checkout-form");
  await expect(form.getByRole("button", { name: /^Pay EGP\s3,000$/ })).toBeVisible();
  await visitor.getByRole("button", { name: "Have a promo code?" }).click();
  const field = visitor.getByRole("textbox", { name: "Promo code" });
  await field.fill("NOSUCHCODE");
  await visitor.getByRole("button", { name: "Apply" }).click();
  await expect(
    visitor
      .getByText("This code can't be used. Check the spelling and try again.")
      .filter({ visible: true }),
  ).toBeVisible();
  await field.fill(code.toLowerCase());
  await visitor.getByRole("button", { name: "Apply" }).click();
  await expect(visitor.getByText(`Code ${code} applied`).filter({ visible: true })).toBeVisible();
  await expect(
    visitor.getByText(`Promo ${code} (20% off)`).filter({ visible: true }),
  ).toBeVisible();
  await expect(form.getByRole("button", { name: /^Pay EGP\s2,400$/ })).toBeVisible();
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // AC-6: the provider is asked for exactly the discounted total.
  await fillDetails(visitor, ["Mona Adel", "Karim Adel"]);
  await payAndOpenProvider(visitor);
  await expect(visitor.getByText(/Amount: EGP 2,400/)).toBeVisible();
  await providerAction(visitor, "Pay");
  await expectPath(visitor, `/bookings/${reference}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");

  // AC-9: the booking page and the confirmation email show the code and what it took off.
  const main = visitor.locator("main");
  await expect(main.getByText(`Promo code ${code}`)).toBeVisible();
  await expect(main.getByRole("definition").filter({ hasText: /^EGP\s2,400$/ })).toBeVisible();
  const confirmation = await outboxEmail(reference, "confirmation");
  expect(confirmation.text).toMatch(new RegExp(`Promo code: ${code}, EGP\\s600 off`));
  expect(confirmation.text).toMatch(/Total paid: EGP\s2,400/);

  // AC-1: the admin sees one use and the discount Leal pays.
  await page.goto("/admin/promo-codes");
  await page.getByRole("link", { name: code }).click();
  await expect(page.getByText(/^Used by 1 person so far, EGP\s600 off in all\.$/)).toBeVisible();
  await expect(page.getByRole("link", { name: reference })).toBeVisible();

  // AC-4: the same email applies it, but cannot pay with it again.
  const second = await visitorPage(browser);
  await reserve(second, trip.slug, { adults: 1 });
  await second.getByRole("button", { name: "Have a promo code?" }).click();
  await second.getByRole("textbox", { name: "Promo code" }).fill(code);
  await second.getByRole("button", { name: "Apply" }).click();
  await expect(second.getByText(`Code ${code} applied`).filter({ visible: true })).toBeVisible();
  await fillDetails(second, ["Mona Adel"]);
  await second.locator("#checkout-form").locator('button[type="submit"]').click();
  await expect(
    second.getByText("This code can't be used with this email. Remove it to pay the normal price."),
  ).toBeVisible();

  // AC-12: the trip page shows the normal price, never a crossed out one.
  await visitor.goto(`/trips/${trip.slug}`);
  await expect(visitor.locator("main s, main del")).toHaveCount(0);
});
