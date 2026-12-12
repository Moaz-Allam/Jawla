import { expect, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { completeAndPublish, createDraft, overflowX } from "./support/trips";

// Spec 0003 journeys at 390px on `next start`, against a real local Supabase (scripts/e2e.mjs).
// Each journey makes its own agency and trip, so they run in parallel safely.

const PHONE = { width: 390, height: 844 };

test("admin publishes a trip; tourists see it in English and Arabic; unpublishing makes it 404 (AC-2, AC-3, AC-5, AC-6, AC-10, AC-11, AC-17)", async ({
  page,
  browser,
}) => {
  const agency = await freshAgencyLogin("publish");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "publish");

  // A draft is invisible to the public.
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(404);

  await completeAndPublish(page);

  // English page: title, price per person in EGP, the cover through Next.js image resizing.
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(200);
  await expect(visitor.locator("html")).toHaveAttribute("lang", "en");
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(trip.title);
  await expect(visitor.getByText(/EGP\s1,500/).first()).toBeVisible();
  const cover = visitor
    .getByRole("list", { name: "Photos and videos of this trip" })
    .locator("img")
    .first();
  await expect(cover).toBeVisible();
  await expect(cover).toHaveAttribute("src", /\/_next\/image\?url=/);
  await expect
    .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  // No departures yet (spec 0004 AC-7): on phones the booking bar says so and stays off (spec 0013
  // round 4, AC-14); the sheet with the Dates section never opens.
  await expect(visitor.getByRole("button", { name: "No dates yet" })).toBeDisabled();
  await expect(visitor.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    new RegExp(`/trips/${trip.slug}$`),
  );
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // Arabic page: right to left chrome, trip content kept in English, Western digits.
  expect((await visitor.goto(`/ar/trips/${trip.slug}`))?.status()).toBe(200);
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(trip.title);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveAttribute("lang", "en");
  await expect(visitor.getByRole("button", { name: "لا مواعيد بعد" })).toBeDisabled();
  await expect(visitor.getByText(/1,500/).first()).toBeVisible();
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // The gallery viewer opens, closes with Escape, and gives focus back to its opener (AC-12).
  const galleryButton = visitor.getByRole("button", { name: /افتح المعرض/ }).first();
  await galleryButton.click();
  await expect(visitor.getByRole("dialog", { name: "المعرض" })).toBeVisible();
  await visitor.keyboard.press("Escape");
  await expect(visitor.getByRole("dialog")).toHaveCount(0);
  await expect(galleryButton).toBeFocused();

  // Unpublish: the very next request is a 404 in both languages (AC-10).
  await page.goto(trip.editorUrl);
  await page.getByRole("button", { name: "Hide from the site" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Unpublished." })).toBeVisible();
  // The visitor last chose Arabic, so the unprefixed path answers in Arabic too (next-intl cookie).
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(404);
  expect((await visitor.goto(`/ar/trips/${trip.slug}`))?.status()).toBe(404);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("لم نعثر على هذه الصفحة.");
  const fresh = await (await browser.newContext({ viewport: PHONE })).newPage();
  expect((await fresh.goto(`/trips/${trip.slug}`))?.status()).toBe(404);
  await expect(fresh.getByRole("heading", { level: 1 })).toHaveText("We couldn't find that page.");
});

test("disabling the agency hides its published trip; enabling shows it again (AC-10)", async ({
  page,
  browser,
}) => {
  const agency = await freshAgencyLogin("hide");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "hide");
  await completeAndPublish(page);

  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(200);

  await page.goto(`/admin/agencies/${agency.agencyId}`);
  await page.getByLabel("Reason (required)").fill("E2E: hide its trips");
  // Scoped: the Verification section (slice 08b) has checkboxes too.
  await page.getByRole("region", { name: "Access", exact: true }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Disable agency" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agency disabled" })).toBeVisible();
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(404);

  // The admin list marks it, and the trip keeps its status.
  await page.goto(`/admin/trips?agency=${agency.agencyId}`);
  await expect(page.getByRole("row").filter({ hasText: trip.title })).toContainText(
    "Hidden: agency disabled",
  );

  await page.goto(`/admin/agencies/${agency.agencyId}`);
  await page.getByRole("button", { name: "Enable agency" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agency enabled" })).toBeVisible();
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(200);
});

test("anonymous Data API callers see no drafts or contacts, and select=* is refused (AC-15)", async ({
  page,
  request,
}) => {
  const agency = await freshAgencyLogin("probe");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const draft = await createDraft(page, agency.name, "probe");

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const headers = { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! };

  const drafts = await request.get(
    `${base}/rest/v1/trips?select=id,slug,status&slug=eq.${draft.slug}`,
    { headers },
  );
  expect(drafts.ok()).toBe(true);
  expect(await drafts.json()).toEqual([]);

  const contacts = await request.get(`${base}/rest/v1/agency_contacts?select=agency_id`, {
    headers,
  });
  expect(contacts.ok()).toBe(false);

  const everything = await request.get(`${base}/rest/v1/trips?select=*`, { headers });
  expect(everything.ok()).toBe(false);

  const agencies = await request.get(`${base}/rest/v1/agencies?select=disabled_reason`, {
    headers,
  });
  expect(agencies.ok()).toBe(false);
});
