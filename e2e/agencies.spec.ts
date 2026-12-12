import { expect, type Page, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  FIXTURE_PHOTO,
  overflowX,
} from "./support/trips";

// Spec 0006 slice 08a journeys at 390px on `next start`, against a real local Supabase. Each journey
// makes its own agency (and trip), so it never depends on other journeys' data.

const PHONE = { width: 390, height: 844 };

/**
 * The agency is absent from a search for its own name, whatever other journeys have listed: the page
 * says "No agencies match" when others are listed, or "No agencies are listed yet" when none are
 * (a fresh database), and never shows the agency's card.
 */
async function expectNotListed(visitor: Page, name: string, prefix = "") {
  await visitor.goto(`${prefix}/agencies?q=${encodeURIComponent(name)}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Agencies in Egypt");
  await expect(visitor.getByRole("article").filter({ hasText: name })).toHaveCount(0);
  await expect(
    visitor.getByText(new RegExp(`No agencies match “${name}”\\.|No agencies are listed yet\\.`)),
  ).toBeVisible();
}

test("admin fills an agency's profile and adds a photo; tourists find it on the list, open its page in both languages, and reach it from the trip page; disabling hides it everywhere (spec 0006 AC-1 to AC-14)", async ({
  page,
  browser,
  request,
}) => {
  const agency = await freshAgencyLogin("agencies");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");

  // A published trip with an open date, so the agency is listed (AC-1).
  const trip = await createDraft(page, agency.name, "agencies");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 6);

  // Admin: the title, the profile (an email address is refused), and a captioned photo (AC-7, AC-8).
  await page.goto(`/admin/agencies/${agency.agencyId}`);
  await page.getByLabel("Title (optional)").fill("Reef and desert day trips");
  await page.getByRole("button", { name: "Save title" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Title saved." })).toBeVisible();

  const about = page.getByLabel("About (optional)");
  await about.fill("Write to bookings@agency.test for group rates.");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(
    page.getByText(
      /Remove contact details: email addresses, websites, social media handles, and phone numbers/,
    ),
  ).toBeVisible();
  await about.fill(
    "Small groups <b>only</b>, with guides from Dahab.\n\nEvery trip starts in the town centre.",
  );
  await page.getByLabel("Office area (optional)").fill("Dahab, South Sinai");
  await page.getByLabel("Founding year (optional)").fill("2004");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();

  const media = page.getByRole("region", { name: "Photos and videos" });
  await media.locator('input[type="file"][multiple]').setInputFiles(FIXTURE_PHOTO);
  await expect(media.getByText("trip-photo.jpg: Upload complete.")).toBeVisible({
    timeout: 20_000,
  });
  await media.getByLabel("Caption (alt text)").fill("Our office in Dahab");
  await media.getByRole("button", { name: "Save caption" }).click();
  await expect(media.getByText("Caption saved.")).toBeVisible();
  await expect(page.getByRole("link", { name: "View public page" })).toHaveAttribute(
    "href",
    `/agencies/${agency.slug}`,
  );

  // Tourist: the list finds the agency by search, with the card's facts; a searched list is not
  // indexed (AC-1 to AC-3, AC-12).
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  await visitor.goto(`/agencies?q=${encodeURIComponent(agency.name)}`);
  await expect(visitor.getByText("1 agency", { exact: true })).toBeVisible();
  const card = visitor.getByRole("article").filter({ hasText: agency.name });
  await expect(card).toContainText("Reef and desert day trips");
  await expect(card).toContainText("Dahab, South Sinai");
  await expect(card).toContainText("1 trip");
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, follow",
  );

  // Its page: header, facts, About as plain text, the gallery, and its trips; no contact detail
  // (AC-4, AC-5, AC-9, AC-12, rules 3 and 11).
  await card.getByRole("link", { name: agency.name }).click();
  await expect(visitor).toHaveURL(new RegExp(`/agencies/${agency.slug}$`));
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(agency.name);
  // The facts are label and value rows in the hero (spec 0013 DetailHero).
  const facts = visitor.getByRole("region", { name: agency.name });
  await expect(facts.getByRole("term").filter({ hasText: "Operating since" })).toBeVisible();
  await expect(facts.getByRole("definition").filter({ hasText: "2004" })).toBeVisible();
  await expect(
    visitor.getByText("Small groups <b>only</b>, with guides from Dahab."),
  ).toBeVisible();
  await expect(visitor.getByRole("button", { name: /Our office in Dahab/ }).first()).toBeVisible();
  await expect(visitor.getByRole("heading", { name: `Trips with ${agency.name}` })).toBeVisible();
  await expect(visitor.getByRole("article").filter({ hasText: trip.title })).toBeVisible();
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  expect(await visitor.content()).not.toContain(agency.email);
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // Arabic: right to left, Western digits, no sideways scroll (AC-14).
  await visitor.goto(`/ar/agencies/${agency.slug}`);
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  const factsAr = visitor.getByRole("region", { name: agency.name });
  await expect(factsAr.getByRole("term").filter({ hasText: "تعمل منذ" })).toBeVisible();
  await expect(factsAr.getByRole("definition").filter({ hasText: "2004" })).toBeVisible();
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // The trip page's agency block links to the page (AC-6). `/en/...`: the last page was Arabic.
  await visitor.goto(`/en/trips/${trip.slug}`);
  const agencyBlock = visitor.getByRole("region", { name: "About the agency" });
  await expect(
    agencyBlock.getByRole("link", { name: `View the page of ${agency.name}` }),
  ).toHaveAttribute("href", `/agencies/${agency.slug}`);
  await expect(agencyBlock).toContainText("Operating since 2004");
  await expect(agencyBlock).toContainText("Dahab, South Sinai");

  // Home and footer reach the list on phones; the header link waits for 1280 pixels (AC-6; the
  // phone Menu was removed, owner 2026-12-05).
  await visitor.goto("/en");
  // The agencies spotlight's "See all agencies" pill (spec 0013 round 4, AC-21).
  await expect(
    visitor
      .getByRole("region", { name: /agencies behind the trips/ })
      .getByRole("link", { name: "See all agencies" }),
  ).toHaveAttribute("href", "/agencies");
  await expect(
    visitor.getByRole("contentinfo").getByRole("link", { name: "All agencies" }),
  ).toHaveAttribute("href", "/agencies");
  await expect(
    visitor.getByRole("banner").getByRole("link", { name: "Agencies", exact: true }),
  ).toBeHidden();
  const desktop = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 } })
  ).newPage();
  await desktop.goto("/en");
  await expect(
    desktop.getByRole("banner").getByRole("link", { name: "Agencies", exact: true }),
  ).toBeVisible();

  // The sitemap lists the list and the agency in both languages (AC-12).
  const sitemap = await (await visitor.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/agencies<");
  expect(sitemap).toContain(`/agencies/${agency.slug}<`);
  expect(sitemap).toContain(`/ar/agencies/${agency.slug}<`);

  // Anonymous Data API callers read the active agency's media, never `select=*` or a write (AC-10).
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const headers = { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! };
  const mediaRows = `${base}/rest/v1/agency_media?select=id,kind,caption&agency_id=eq.${agency.agencyId}`;
  const visible = await request.get(mediaRows, { headers });
  expect(visible.ok()).toBe(true);
  expect(await visible.json()).toHaveLength(1);
  expect((await request.get(`${base}/rest/v1/agency_media?select=*`, { headers })).ok()).toBe(
    false,
  );
  const write = await request.post(`${base}/rest/v1/agency_media`, {
    headers: { ...headers, "Content-Type": "application/json" },
    data: {
      agency_id: agency.agencyId,
      kind: "photo",
      storage_path: `agencies/${agency.agencyId}/e0000000-0000-4000-8000-000000000001.jpg`,
      width: 10,
      height: 10,
    },
  });
  expect(write.ok()).toBe(false);

  // Disabling the agency hides its page, list entry, sitemap entry, and media rows at once (AC-4,
  // AC-9, AC-11).
  await page.goto(`/admin/agencies/${agency.agencyId}`);
  await page.getByLabel("Reason (required)").fill("E2E: hide its page");
  // Scoped: the Verification section (slice 08b) has checkboxes too.
  await page.getByRole("region", { name: "Access", exact: true }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Disable agency" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agency disabled" })).toBeVisible();
  expect((await visitor.goto(`/en/agencies/${agency.slug}`))?.status()).toBe(404);
  await expectNotListed(visitor, agency.name, "/en");
  expect(await (await visitor.request.get("/sitemap.xml")).text()).not.toContain(
    `/agencies/${agency.slug}<`,
  );
  expect(await (await request.get(mediaRows, { headers })).json()).toEqual([]);
});

test("an agency with no visible trip keeps its page but is neither indexed nor listed; an unknown agency is the 404; a page past the end goes to the last page (AC-1, AC-4, AC-5, AC-12)", async ({
  browser,
}) => {
  const agency = await freshAgencyLogin("quiet");
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  expect((await visitor.goto(`/agencies/${agency.slug}`))?.status()).toBe(200);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(agency.name);
  await expect(visitor.getByText("No trips here yet.")).toBeVisible();
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, follow",
  );
  await expectNotListed(visitor, agency.name);

  expect((await visitor.goto("/agencies/no-such-agency-anywhere"))?.status()).toBe(404);
  await visitor.goto("/agencies?page=99999");
  await expect(visitor).toHaveURL(/\/agencies(\?page=\d+)?$/);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Agencies in Egypt");
});

// Spec 0014: an agency adds its own logo and photo from the portal; they go live on its page at once.
test("an agency uploads its own logo and photo from the portal (spec 0014)", async ({
  browser,
}) => {
  const agency = await freshAgencyLogin("selfmedia");
  const page = await (await browser.newContext()).newPage();
  await signIn(page, agency.email, agency.password);
  await expectPath(page, "/portal");
  await page.goto("/portal/profile");

  const logo = page.getByRole("region", { name: "Your logo" });
  await logo.locator('input[type="file"]').setInputFiles(FIXTURE_PHOTO);
  await expect(logo.getByText("Logo saved.")).toBeVisible({ timeout: 20_000 });

  const media = page.getByRole("region", { name: "Photos and videos" });
  await media.locator('input[type="file"][multiple]').setInputFiles(FIXTURE_PHOTO);
  await expect(media.getByText("trip-photo.jpg: Upload complete.")).toBeVisible({
    timeout: 20_000,
  });
  await media.getByLabel("Caption (alt text)").fill("Our boat in Hurghada");
  await media.getByRole("button", { name: "Save caption" }).click();
  await expect(media.getByText("Caption saved.")).toBeVisible();

  // Live at once on the public page: the photo in the header collage, the logo beside the name.
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  await visitor.goto(`/agencies/${agency.slug}`);
  await expect(visitor.getByRole("button", { name: /Our boat in Hurghada/ })).toBeVisible();
  await expect(
    visitor.locator(`img[src*="${agency.agencyId}"][src*="logo-"]`).first(),
  ).toBeAttached();
});
