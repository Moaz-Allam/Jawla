import { expect, type Page, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { cairoDate, FIXTURE_PHOTO, overflowX } from "./support/trips";

// Spec 0031 (the standard trip form, group trips, and the photo check, owner 2026-12-28) at 390px:
// an agency answers the nine steps on its phone; the site writes the sentences around the few words
// it types itself (spec 0035: its activities, as typed). It sends the trip, an admin sends one photo back and approves the rest, the agency
// replaces that photo, and the trip goes live by itself in both languages. Then its dates never pass
// its largest group.

const PHONE = { width: 390, height: 844 };

function question(page: Page, text: string) {
  return page.getByRole("group", { name: new RegExp(`^${text.replace(/[?]/g, "\\?")}`) }).last();
}

async function choose(page: Page, text: string, ...answers: string[]) {
  for (const answer of answers) {
    await question(page, text).getByText(answer, { exact: true }).click();
  }
}

async function next(page: Page, heading: string) {
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
}

async function addPhoto(page: Page, box: string) {
  await page
    .getByLabel(new RegExp(`(Add a|Replace the) photo: ${box}$`))
    .setInputFiles(FIXTURE_PHOTO);
  await expect(page.getByLabel(`Replace the photo: ${box}`)).toBeAttached({ timeout: 20_000 });
}

test("an agency builds a trip from questions, an admin checks its photos, and it goes live (spec 0031)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const agency = await freshAgencyLogin("form");
  const portal = await (await browser.newContext({ viewport: PHONE })).newPage();
  await signIn(portal, agency.email, agency.password);
  await expectPath(portal, "/portal");

  await portal.goto("/portal/trips/new");
  await portal.getByLabel("Where does the trip go?").selectOption({ label: "Dahab" });
  await portal.getByRole("button", { name: "Start", exact: true }).click();
  await expectPath(portal, /\/portal\/trips\/[0-9a-f-]{36}\/edit$/);
  await expect(portal.getByRole("heading", { level: 2, name: "The trip" })).toBeVisible();

  await choose(portal, "Which cities does it leave from?", "Dahab");
  await choose(portal, "Do travelers go home the same day?", "Yes, back the same day");
  await portal.getByLabel("What time do you leave?").fill("08:00");
  await portal.getByLabel("What time are you back?").fill("17:00");

  // The group: the smallest can never pass the largest.
  await next(portal, "The group");
  const largest = portal.getByRole("textbox", { name: /^What is the largest group/ });
  const smallest = portal.getByRole("textbox", { name: /^How many travelers does the trip need/ });
  await largest.fill("4");
  await smallest.fill("6");
  await smallest.blur();
  await expect(
    portal.getByText("The smallest group is larger than the largest one."),
  ).toBeVisible();
  await largest.fill("12");
  await smallest.fill("4");
  await smallest.blur();
  await expect(portal.getByText("Small group trip: up to 12 travelers")).toBeVisible();

  await next(portal, "Guide and fitness");
  await choose(portal, "Which languages does the guide speak?", "English", "Arabic");
  await portal.getByRole("textbox", { name: /^What is the youngest age/ }).fill("8");
  await choose(portal, "How hard is the trip?", "Easy: short walks");
  await choose(portal, "Who is it good for?", "Adults", "Couples");
  await choose(portal, "Who should not come?", "Nobody: everyone can join");

  // The plan: places come from the list; spec 0035: the agency types each activity, and a follow up
  // asks what it costs.
  await next(portal, "The plan");
  await portal.getByRole("button", { name: "Blue Hole", exact: true }).click();
  // Hours and minutes, however they are typed: 150 minutes are 2 hours and 30.
  const stay = question(portal, "How long do you stay here?");
  await stay.getByRole("textbox", { name: "Minutes" }).fill("150");
  await stay.getByRole("textbox", { name: "Minutes" }).blur();
  await expect(stay.getByRole("textbox", { name: "Hours" })).toHaveValue("2");
  await expect(stay.getByRole("textbox", { name: "Minutes" })).toHaveValue("30");
  const typeActivity = async (name: string, about: string) => {
    await portal.getByRole("textbox", { name: "Its name" }).fill(name);
    await portal.getByRole("textbox", { name: "A short description" }).last().fill(about);
    await portal.getByRole("button", { name: "Add this activity" }).click();
  };
  await typeActivity("Snorkeling", "An hour on the reef with masks and fins.");
  await choose(portal, "Snorkeling: is it in the trip price?", "In the price");
  // With one stop, the price covers at least two activities there.
  await typeActivity("Swimming", "Free time in the lagoon's shallow water.");
  await choose(portal, "Swimming: is it in the trip price?", "In the price");
  // Spec 0035: the entry ticket is an activity every traveler pays for when booking.
  await typeActivity("Entry ticket", "The protected area's fee.");
  await choose(portal, "Entry ticket: is it in the trip price?", "Paid extra");
  await choose(
    portal,
    "Entry ticket: can travelers choose whether to take it?",
    "No, every traveler has it",
  );
  await choose(
    portal,
    "Entry ticket: do Egyptians pay the same as everyone else?",
    "Yes, one price for everyone",
  );
  await portal.getByRole("textbox", { name: "Entry ticket: price per person" }).fill("100");
  await choose(portal, "Do you stop at a shop?", "No");

  await next(portal, "Getting there");
  await choose(portal, "How do travelers join?", "They come to a meeting point");
  // Spec 0035: one meeting point for each city the trip leaves from.
  await choose(portal, "Dahab: where do you meet?", "Dahab Lighthouse");
  await choose(portal, "What do you drive?", "Minibus");
  await choose(portal, "Does it have air conditioning?", "Yes");
  await question(portal, "How long is the drive, one way?")
    .getByRole("textbox", { name: "Minutes" })
    .fill("25");

  await next(portal, "What the price covers");
  for (const meal of ["Breakfast", "Lunch", "Dinner", "Snack"]) {
    await choose(portal, meal, "Not in the price");
  }
  await choose(portal, "Which drinks are in the price?", "Water");
  await choose(portal, "Does a photographer come along?", "No");

  await next(portal, "Before they come");
  await choose(portal, "What is not allowed?", "Touching or taking coral");
  await next(portal, "Price");
  await portal.getByRole("textbox", { name: "What does one adult pay?" }).fill("1500");
  await choose(portal, "Do children pay less?", "No, the same price");

  // Photos: the rules in words and pictures, then one box per moment of the trip.
  await next(portal, "Photos");
  await expect(portal.getByText("Posters, flyers, collages, or frames")).toBeVisible();
  const boxes = [
    "Travelers at the main place",
    "The main place",
    "People doing the main activity",
    "Your guide with a group",
    "The vehicle",
    "More moments",
  ];
  for (const box of boxes.slice(0, -1)) await addPhoto(portal, box);
  await portal.getByLabel("Add a photo: More moments").setInputFiles(FIXTURE_PHOTO);
  await expect(portal.getByText(/^6 photos\./)).toBeVisible({ timeout: 20_000 });

  await portal.getByRole("button", { name: "Go to the check page" }).click();
  await expect(portal.getByText("Everything is answered.")).toBeVisible();
  await portal.getByRole("button", { name: /^Send to .+ and publish$/ }).click();
  await expect(portal.getByText(/is checking your photos$/)).toBeVisible();

  // The admin sends the vehicle back and approves the rest: the trip stays a draft.
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  await page.goto("/admin/photos");
  const waiting = page.getByRole("region").filter({ hasText: agency.name });
  const vehicle = waiting.getByRole("listitem").filter({ hasText: "The vehicle" });
  await vehicle.getByLabel("What is wrong with it?").selectOption("wrong_box");
  await vehicle.getByRole("button", { name: "Send back" }).click();
  await expect(waiting.getByRole("listitem")).toHaveCount(5);
  for (let left = 5; left > 0; left--) {
    await waiting.getByRole("button", { name: "Approve" }).first().click();
    await expect(waiting.getByRole("listitem")).toHaveCount(left - 1);
  }

  await portal.goto("/portal/trips");
  const card = portal.getByRole("article");
  await expect(card).toContainText("Draft");
  await expect(card).toContainText("A photo came back");
  await card.getByRole("link", { name: "Edit trip" }).click();
  await expect(portal.getByText("The trip needs another photo")).toBeVisible();
  await expect(
    portal.getByText("Sent back: It does not show what this box asks for"),
  ).toBeVisible();
  await addPhoto(portal, "The vehicle");
  await expect(portal.getByText(/is checking your photos$/)).toBeVisible();

  // The last photo passes, and the trip is live without another press.
  await page.goto("/admin/photos");
  await waiting.getByRole("button", { name: "Approve" }).click();
  await expect(waiting).toHaveCount(0);
  await portal.goto("/portal/trips");
  await expect(card).toContainText("Published");
  const href = await card.getByRole("link", { name: "View on site" }).getAttribute("href");

  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  expect((await visitor.goto(href!))?.status()).toBe(200);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(/^From Dahab: Blue Hole/);
  await expect(visitor.getByText("Small group trip: up to 12 travelers").first()).toBeVisible();
  await expect(visitor.getByRole("region", { name: "Included in the price" })).toContainText(
    "Return transport from Dahab by air conditioned minibus",
  );
  await expect(visitor.getByRole("region", { name: "Not included" })).toContainText(
    "EGP 100 per person",
  );
  await expect(visitor.getByRole("region", { name: "Before you come" })).toContainText(
    "What to bring",
  );
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);
  expect((await visitor.goto(`/ar${href}`))?.status()).toBe(200);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(/^من دهب: البلو هول/);
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // A date never sells more seats than the largest group. Spec 0034: the dates sit in the Price step.
  await card.getByRole("link", { name: "Edit trip" }).click();
  await portal
    .getByRole("navigation", { name: "Steps" })
    .getByRole("button", { name: /^Price/ })
    .click();
  await expect(portal.getByRole("heading", { level: 2, name: "Price" })).toBeVisible();
  const dates = portal.getByRole("region", { name: "Departures" });
  await expect(dates.getByLabel("Departure time (Egypt time)")).toHaveValue("08:00");
  await dates.getByLabel("Date 1", { exact: true }).fill(cairoDate(9));
  await dates.getByLabel("Seats per departure").fill("13");
  await dates.getByRole("button", { name: "Add departures" }).click();
  await expect(
    dates.getByText("This trip takes at most 12 travelers, so a date cannot have more seats."),
  ).toBeVisible();
  await dates.getByLabel("Seats per departure").fill("12");
  await dates.getByRole("button", { name: "Add departures" }).click();
  await expect(dates.getByRole("status").filter({ hasText: "1 departure added." })).toBeVisible();
});
