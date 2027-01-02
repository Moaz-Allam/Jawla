import { expect, type Page, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { cairoDate, FIXTURE_PHOTO, overflowX } from "./support/trips";

// Spec 0031 (the standard trip form, group trips, and the photo check, owner 2026-12-28) at 390px:
// an agency answers the nine steps on its phone (spec 0040: its plan day by day, with no places); the site writes the sentences around the few words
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

  // The plan. Spec 0040 (owner 2027-01-02, notes from Taye3): no places on a public trip, only the
  // day's activities in order, picked from Leal's list or typed in up to 10 words. Right after each
  // name: whether travelers choose it, whether the price has it, whether Egyptians pay the same; then a
  // short description only if the agency wants one.
  await next(portal, "The plan");
  await expect(portal.getByRole("button", { name: "Blue Hole", exact: true })).toHaveCount(0);
  await expect(question(portal, "How long do you stay here?")).toHaveCount(0);
  const add = async (name: string) => {
    await portal.getByRole("combobox", { name: "Add an activity" }).fill(name);
    await portal.getByRole("button", { name: "Add this activity" }).click();
  };
  const everyone = async (name: string, cost: "In the price" | "Paid extra") => {
    await choose(
      portal,
      `${name}: can travelers choose whether to take it?`,
      "No, every traveler has it",
    );
    await choose(portal, `${name}: is it in the trip price?`, cost);
  };
  // From Leal's list, with no description.
  await add("Snorkeling");
  await everyone("Snorkeling", "In the price");
  await expect(
    question(portal, "Snorkeling: do you want to add a short description?").getByRole("radio", {
      name: "No",
    }),
  ).toBeChecked();
  // The agency's own, with a description.
  await add("Free time in the lagoon");
  await everyone("Free time in the lagoon", "In the price");
  await choose(portal, "Free time in the lagoon: do you want to add a short description?", "Yes");
  const about = portal.getByRole("textbox", { name: "A short description" });
  await about.fill("Swimming in the lagoon's shallow water.");
  await about.blur();
  // A name is at most 10 words.
  await add("One two three four five six seven eight nine ten eleven");
  await expect(
    portal.getByText("Write the name in up to 10 words.", { exact: false }),
  ).toBeVisible();
  // Spec 0035: the entry ticket is an activity every traveler pays for when booking.
  await add("Entry ticket");
  await everyone("Entry ticket", "Paid extra");
  await choose(
    portal,
    "Entry ticket: do Egyptians pay the same as everyone else?",
    "Yes, one price for everyone",
  );
  await portal.getByRole("textbox", { name: "Entry ticket: price per person" }).fill("100");
  // Spec 0040: no shop question.
  await expect(question(portal, "Do you stop at a shop?")).toHaveCount(0);

  await next(portal, "Getting there");
  await choose(portal, "How do travelers join?", "They come to a meeting point");
  // Spec 0035: one meeting point for each city the trip leaves from.
  // Spec 0040: or a place the agency names itself, with its Google Maps link.
  await choose(portal, "Dahab: where do you meet?", "Other, please specify");
  const own = portal.getByRole("textbox", { name: "Dahab: the meeting point's name" });
  await own.fill("Lighthouse main gate");
  await own.blur();
  const map = portal.getByRole("textbox", { name: "Its Google Maps link" });
  await expect(map).toBeEnabled();
  await map.fill("https://example.com/map");
  await map.blur();
  await expect(portal.getByText("Paste a link from Google Maps", { exact: false })).toBeVisible();
  await map.fill("https://maps.app.goo.gl/AbCd1234");
  await map.blur();
  await choose(portal, "What do you drive?", "Minibus");
  await choose(portal, "Does it have air conditioning?", "Yes");
  await question(portal, "How long is the drive, one way?")
    .getByRole("textbox", { name: "Minutes" })
    .fill("25");

  await next(portal, "What the price covers");
  for (const meal of ["Breakfast", "Lunch", "Dinner", "Snack"]) {
    await choose(portal, meal, "Not in the price");
  }
  // Snorkeling came from Leal's list, which knows it needs masks and fins.
  await choose(portal, "Is the equipment in the price?", "In the price");
  // Spec 0040: no drinks question.
  await expect(question(portal, "Which drinks are in the price?")).toHaveCount(0);
  await choose(portal, "Does a photographer come along?", "No");

  await next(portal, "Before they come");
  await choose(portal, "What is not allowed?", "Touching or taking coral");
  await next(portal, "Price");
  await portal.getByRole("textbox", { name: "What does one adult pay?" }).fill("1500");
  await choose(portal, "Do children pay less?", "No, the same price");

  // Photos. Spec 0040: one rule, and the photos day by day: a cover and at least one of the day, 6 in all.
  await next(portal, "Photos");
  await expect(
    portal.getByText(
      "Photos only: no text, prices or program details written on them, like a flyer.",
    ),
  ).toBeVisible();
  await addPhoto(portal, "Travelers at the main place");
  const day = portal.getByRole("region", { name: "Photos of the day" });
  await expect(day).toContainText("Snorkeling");
  for (let n = 1; n <= 5; n++) {
    await day.getByLabel("Add a photo: Photos of the day").setInputFiles(FIXTURE_PHOTO);
    await expect(day.getByRole("img")).toHaveCount(n, { timeout: 20_000 });
  }
  await expect(day.getByLabel("Add a photo: Photos of the day")).toHaveCount(0);
  await expect(portal.getByText(/^6 photos\./)).toBeVisible({ timeout: 20_000 });

  await portal.getByRole("button", { name: "Go to the check page" }).click();
  await expect(portal.getByText("Everything is answered.")).toBeVisible();
  await portal.getByRole("button", { name: /^Send to .+ and publish$/ }).click();
  await expect(portal.getByText(/is checking your photos$/)).toBeVisible();

  // The admin sends the cover back and approves the rest: the trip stays a draft.
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  await page.goto("/admin/photos");
  const waiting = page.getByRole("region").filter({ hasText: agency.name });
  const cover = waiting.getByRole("listitem").filter({ hasText: "Travelers at the main place" });
  await cover.getByLabel("What is wrong with it?").selectOption("wrong_box");
  await cover.getByRole("button", { name: "Send back" }).click();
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
  await addPhoto(portal, "Travelers at the main place");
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
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(/^From Dahab/);
  // Spec 0040: the plan is the activities, with the day's photos in a row under them.
  await expect(visitor.getByRole("region", { name: "Included in the price" })).toContainText(
    "Free time in the lagoon",
  );
  await expect(
    visitor.getByText("Lighthouse main gate").filter({ visible: true }).first(),
  ).toBeVisible();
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
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(/^من دهب/);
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
