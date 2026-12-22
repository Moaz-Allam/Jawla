import { expect, test } from "@playwright/test";
import {
  dateButtons,
  openTripDates,
  PHONE,
  publicSeats,
  reserve,
  tripIdOf,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { addDeparture, cairoDate, completeAndPublish, createDraft } from "./support/trips";

// Spec 0024 (a price per date, owner 2026-12-21), AC-4, AC-6, AC-7, AC-10, AC-11 at 390px: an admin
// publishes a trip at EGP 1,500, then its agency, in the portal, gives one date its own EGP 1,200 and
// leaves one following the trip. The panel lists "EGP 1,200" and
// "Trip price"; the trip page reads "From EGP 1,200", each date shows its price, and the total
// follows the chosen date; the card reads "From EGP 1,200" and the price filter uses it; a hold of 2
// adults on the EGP 1,200 date is charged EGP 2,400.
// Spec 0025 (optional activities and notes), AC-2, AC-4, AC-5: an optional step with its price and a
// note, written by the agency in its editor, show on the trip page.

test("an agency's date with its own price sells at that price (spec 0024)", async ({
  page,
  browser,
}) => {
  const agency = await freshAgencyLogin("dateprice");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const { title, slug } = await createDraft(page, agency.name, "dateprice");
  await completeAndPublish(page);

  // The agency itself, in its portal: spec 0025 AC-4, a note and an optional activity with its price.
  const portal = await (await browser.newContext({ viewport: PHONE })).newPage();
  await signIn(portal, agency.email, agency.password);
  await expectPath(portal, "/portal");
  const editorUrl = `/portal/trips/${tripIdOf(slug)}/edit`;
  await portal.goto(editorUrl);
  await expect(portal.getByRole("button", { name: "Save changes" })).toBeEnabled();
  const notes = portal.getByRole("group", { name: "Notes" });
  await notes.getByRole("button", { name: "Add item" }).click();
  await notes.getByRole("textbox", { name: "Item 1" }).fill("Bring a passport copy");
  const itinerary = portal.getByRole("region", { name: "Itinerary" });
  await itinerary.getByRole("button", { name: "Add step" }).click();
  await itinerary.getByLabel("Title", { exact: true }).fill("Kayaking on the Nile");
  await itinerary.getByLabel("Optional activity (not in the trip price)").check();
  await itinerary.getByLabel("Price per person (EGP, optional)").fill("350");
  await portal.getByRole("button", { name: "Save changes" }).click();
  await expect(portal.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // AC-10: one date at its own adult price, one following the trip.
  await portal.goto(editorUrl);
  const panel = portal.getByRole("region", { name: "Departures" });
  await expect(panel.getByText("Leave empty to use the trip price, EGP 1,500.")).toBeVisible();
  await addDeparture(portal, cairoDate(5), 10, { adultPriceEgp: "1200" });
  await addDeparture(portal, cairoDate(6), 10);
  await expect(panel.getByRole("cell", { name: "EGP 1,200" })).toBeVisible();
  await expect(panel.getByRole("cell", { name: "Trip price" })).toBeVisible();

  const visitor = await visitorPage(browser);
  const response = await visitor.request.get(`/api/trips/${tripIdOf(slug)}/departures`);
  const body = (await response.json()) as { departures: { adultPiasters: number }[] };
  expect(body.departures.map((d) => d.adultPiasters)).toEqual([120000, 150000]);
  expect(await publicSeats(visitor, slug)).toEqual([10, 10]);

  // Spec 0025 AC-2: the note in its box, the step marked optional with its price.
  await visitor.goto(`/trips/${slug}`);
  await expect(visitor.getByRole("region", { name: "Good to know" })).toContainText(
    "Bring a passport copy",
  );
  await expect(visitor.getByText("Kayaking on the Nile")).toContainText("Optional");
  await expect(visitor.getByText("EGP 350 per person, paid on the day")).toBeVisible();
  await expect(visitor.getByText("From", { exact: true }).first()).toBeVisible();

  // AC-6: "From" the lowest open date's price; each date shows its price; the total follows it.
  const dates = await openTripDates(visitor, slug);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(title);
  const buttons = dateButtons(dates);
  await expect(buttons).toHaveCount(2);
  await expect(buttons.nth(0)).toContainText("EGP 1,200");
  await expect(buttons.nth(1)).toContainText("EGP 1,500");
  const reserveBox = visitor.locator("[aria-live=polite]").filter({ hasText: "Total" });
  await expect(reserveBox.filter({ visible: true })).toContainText("Total from");
  await expect(reserveBox.filter({ visible: true })).toContainText("EGP 1,200");
  await buttons.nth(1).click();
  await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(reserveBox.filter({ visible: true })).not.toContainText("Total from");
  await expect(reserveBox.filter({ visible: true })).toContainText("EGP 1,500");
  await buttons.nth(0).click();
  await expect(reserveBox.filter({ visible: true })).toContainText("EGP 1,200");

  // AC-7: the card and the price filter use the lowest open date's price.
  const words = title.split(" ").slice(-1)[0] ?? title;
  await visitor.goto(`/en/trips?q=${encodeURIComponent(words)}`);
  const card = visitor.getByRole("article").filter({ hasText: title });
  await expect(card).toContainText("From");
  await expect(card).toContainText("EGP 1,200");
  await visitor.goto(`/en/trips?q=${encodeURIComponent(words)}&max=1250`);
  await expect(visitor.getByRole("article").filter({ hasText: title })).toBeVisible();
  await visitor.goto(`/en/trips?q=${encodeURIComponent(words)}&min=1300`);
  await expect(visitor.getByRole("article").filter({ hasText: title })).toHaveCount(0);

  // AC-4, AC-11: a hold on the EGP 1,200 date is charged its price, not the trip's.
  await visitor.goto(`/trips/${slug}`);
  await reserve(visitor, slug, { adults: 2 });
  await expect(visitor.getByText("EGP 2,400").first()).toBeVisible();
  await expect(visitor.getByText("EGP 3,000")).toHaveCount(0);
  await visitor.context().close();
  await portal.context().close();
});
