import { expect, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, seeded, signIn, unique } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  FIXTURE_PHOTO,
  overflowX,
} from "./support/trips";

// Spec 0005 slice 06a journeys at 390px on `next start`, against a real local Supabase. The journey
// makes its own destination, agency, and trip, so it never depends on other journeys' data.

const PHONE = { width: 390, height: 844 };

test("admin adds a destination with an image and features a trip; tourists find it from home, search, filters, and the destination page (spec 0005 AC-1 to AC-13, AC-15)", async ({
  page,
  browser,
}) => {
  const agency = await freshAgencyLogin("discovery");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");

  // Admin: a new destination (slug prefilled from the name) with its image (AC-13).
  const id = unique();
  const destinationName = `E2E Oasis ${id}`;
  const destinationSlug = `e2e-oasis-${id}`;
  await page.goto("/admin/destinations");
  const addForm = page.getByRole("region", { name: "Add a destination" });
  await addForm.getByLabel("Name", { exact: true }).fill(destinationName);
  await expect(addForm.getByLabel("Web address")).toHaveValue(destinationSlug);
  await addForm.getByRole("button", { name: "Add destination" }).click();
  await expect(addForm.getByRole("status").filter({ hasText: "Destination added." })).toBeVisible({
    timeout: 15_000,
  });
  const destinationCard = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: destinationName }) });
  await destinationCard.locator('input[type="file"]').setInputFiles(FIXTURE_PHOTO);
  await expect(destinationCard.getByText("Image saved.")).toBeVisible({ timeout: 20_000 });
  await expect(destinationCard.getByRole("img", { name: "Current image" })).toBeVisible();

  // Admin: a featured trip in that destination with one open date of 3 seats (AC-10, AC-3).
  const trip = await createDraft(page, agency.name, "discovery");
  await page.getByLabel("Destination", { exact: true }).selectOption({ label: destinationName });
  await page.getByLabel("Featured on the home page").check();
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 3);

  // Admin: the agency's public title (AC-13).
  await page.goto(`/admin/agencies/${agency.agencyId}`);
  await page.getByLabel("Title (optional)").fill("Oasis day trips");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Title saved." })).toBeVisible();

  // Tourist, English home: the featured trip leads the row with its mark, the destination has a
  // tile, and nothing scrolls sideways (AC-9 to AC-11, AC-18).
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  await visitor.goto("/");
  const featured = visitor.getByRole("region", { name: "Featured trips" });
  await expect(featured.getByRole("article").first()).toContainText(trip.title);
  await expect(featured.getByRole("article").first()).toContainText("Featured");
  // The destinations section (spec 0013 also lists destinations in the strip and the footer).
  await expect(
    visitor
      .getByRole("region", { name: "Featured destinations" })
      .getByRole("link", { name: new RegExp(destinationName) }),
  ).toBeVisible();
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // Search from the hero (AC-4): one match, the card's facts, and the page is not indexed (AC-15).
  await visitor.getByRole("searchbox", { name: "Where do you want to go?" }).fill(trip.title);
  await visitor.getByRole("button", { name: "Search", exact: true }).click();
  await expect(visitor).toHaveURL(/\/trips\?q=/);
  await expect(visitor.getByText("1 trip", { exact: true })).toBeVisible();
  const card = visitor.getByRole("article").filter({ hasText: trip.title });
  await expect(card).toContainText("Featured");
  await expect(card).toContainText(/EGP\s1,500/);
  // Spec 0019 AC-4: the next date, never a seat count or the summary.
  await expect(card).toContainText("Next date:");
  await expect(card).not.toContainText(/seats? (available|left)/i);
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, follow",
  );

  // Destination page: banner, count, card, plain GET filters, and a removable chip (AC-5, AC-7, AC-8).
  await visitor.goto(`/destinations/${destinationSlug}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(destinationName);
  const homeCrumb = visitor
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: "Home" });
  const crumbBox = await homeCrumb.boundingBox();
  expect(crumbBox?.width).toBeGreaterThanOrEqual(44);
  expect(crumbBox?.height).toBeGreaterThanOrEqual(44);
  await expect(visitor.getByRole("article").filter({ hasText: trip.title })).toBeVisible();
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  await visitor.goto(`/destinations/${destinationSlug}?min=2000`);
  await expect(visitor.getByText("No trips match these filters.")).toBeVisible();
  await visitor.getByRole("link", { name: /Remove filter: From EGP\s2,000/ }).click();
  await expect(visitor.getByRole("article").filter({ hasText: trip.title })).toBeVisible();

  // Arabic: right to left, Arabic plurals, Western digits, no sideways scroll (AC-18).
  await visitor.goto(`/ar/destinations/${destinationSlug}`);
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  // Spec 0019: the card shows the next date, never a seat count.
  const cardAr = visitor.getByRole("article").filter({ hasText: trip.title });
  await expect(cardAr).toContainText("أقرب موعد:");
  await expect(cardAr).not.toContainText(/مقعد|مقاعد/);
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // The sitemap lists the destination and the trip in both languages (AC-15).
  const sitemap = await (await visitor.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain(`/destinations/${destinationSlug}<`);
  expect(sitemap).toContain(`/ar/trips/${trip.slug}<`);

  // Unpublishing removes the trip from every list on the very next request (AC-17).
  await page.goto(trip.editorUrl);
  await page.getByRole("button", { name: "Hide from the site" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Unpublished." })).toBeVisible();
  // `/en/...`: the visitor's last page was Arabic, and the locale cookie would send `/trips` there.
  await visitor.goto(`/en/trips?q=${encodeURIComponent(trip.title)}`);
  await expect(visitor.getByText(`No trips match “${trip.title}”.`)).toBeVisible();
  await visitor.goto(`/en/destinations/${destinationSlug}`);
  await expect(visitor.getByText("No trips here yet.")).toBeVisible();
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, follow",
  );
  expect(await (await visitor.request.get("/sitemap.xml")).text()).not.toContain(
    `/trips/${trip.slug}<`,
  );
});

test("an unknown destination is the 404 page and a page past the end goes to the last page (AC-1, AC-8)", async ({
  browser,
}) => {
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  expect((await visitor.goto("/destinations/no-such-place-anywhere"))?.status()).toBe(404);
  await visitor.goto("/trips?page=99999&sort=price_desc");
  await expect(visitor).toHaveURL(/\/trips\?sort=price_desc(&page=\d+)?$/);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Trips across Egypt");
});
