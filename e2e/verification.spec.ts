import { expect, type Locator, type Page, test } from "@playwright/test";
import { localSql } from "./support/db";
import { expectPath, freshAgencyLogin, seeded, signIn, unique } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  FIXTURE_PHOTO,
  overflowX,
} from "./support/trips";

// Spec 0006 slice 08b journey at 390px on `next start`, against a real local Supabase: an admin keeps
// an agency's verification record, approving shows the "Verified Provider" mark on all five surfaces,
// leaving Approved removes it, and Suspended disables the agency until an admin moves the status on
// and enables it again. Documents open only through a short lived signed link.

const PHONE = { width: 390, height: 844 };
const MARK = "Verified Provider";

function item(section: Locator, page: Page, label: string): Locator {
  return section
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: label, exact: true }) });
}

test("an admin verifies an agency: the mark shows on all five surfaces while Approved, Suspended hides the agency and blocks Enable, and documents open only by signed link (spec 0006 AC-15 to AC-21, amended 2026-11-20)", async ({
  page,
  browser,
  request,
}) => {
  // A long journey: a trip, five public surfaces, two languages, and four status changes.
  test.setTimeout(180_000);
  const login = await freshAgencyLogin("verified");
  // The home partner row lists 8 agencies alphabetically: a name that sorts first keeps this one in
  // it (the journey ends with the agency disabled, so it leaves the row again).
  const name = `AAA Verified ${unique()}`;
  localSql(`update public.agencies set name = '${name}' where id = '${login.agencyId}';`);

  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, name, "verified");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 6);

  // A new agency starts Pending with nothing checked (AC-15, AC-21).
  await page.goto("/admin/agencies");
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Pending");
  await page.goto(`/admin/agencies/${login.agencyId}`);
  const verification = page.getByRole("region", { name: "Verification", exact: true });
  await expect(verification).toContainText("0 of 5 checked");

  // An item's value and check (AC-15).
  const license = item(verification, page, "Tourism license");
  await license.getByLabel("Details").fill("TL-E2E-0042");
  await license.getByRole("checkbox", { name: "Checked" }).check();
  await license.getByRole("button", { name: "Save item" }).click();
  await expect(license.getByText("Item saved.")).toBeVisible();
  await expect(verification).toContainText("1 of 5 checked");

  // A document: the upload clears the check, and it opens only through a signed link (AC-17).
  await license.locator('input[type="file"]').setInputFiles(FIXTURE_PHOTO);
  await expect(license.getByText("Document saved. Its check was cleared.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(verification).toContainText("0 of 5 checked");
  await license.getByRole("button", { name: "Open document" }).click();
  await page.waitForURL(/\/storage\/v1\/object\/sign\/verification\//);
  const signedUrl = page.url();
  expect((await request.get(signedUrl)).ok()).toBe(true);
  const objectPath = new URL(signedUrl).pathname.split("/object/sign/verification/")[1]!;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const headers = { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! };
  expect(
    (await request.get(`${base}/storage/v1/object/public/verification/${objectPath}`)).ok(),
  ).toBe(false);
  expect(
    (await request.get(`${base}/storage/v1/object/verification/${objectPath}`, { headers })).ok(),
  ).toBe(false);

  // Approving needs every requirement checked (AC-15, amended 2026-11-20), then sets the mark (AC-18).
  await page.goto(`/admin/agencies/${login.agencyId}`);
  await license.getByRole("checkbox", { name: "Checked" }).check();
  await license.getByRole("button", { name: "Save item" }).click();
  await expect(license.getByText("Item saved.")).toBeVisible();
  await verification.getByLabel("Status").selectOption("approved");
  await expect(verification).toContainText(
    "Approving needs all 5 requirements checked (1 of 5 now).",
  );
  await verification.getByLabel("Internal notes").fill("E2E-NOTE-SECRET seen at the office");
  await verification.getByRole("button", { name: "Save verification" }).click();
  await expect(
    verification.getByText("Every requirement must be checked before approving."),
  ).toBeVisible();
  for (const label of [
    "Commercial registration",
    "Company identity",
    "Office and contact information",
    "Authorized representative",
  ]) {
    const row = item(verification, page, label);
    await row.getByRole("checkbox", { name: "Checked" }).check();
    await row.getByRole("button", { name: "Save item" }).click();
    await expect(row.getByText("Item saved.")).toBeVisible();
  }
  await expect(verification).toContainText("5 of 5 checked");
  await verification.getByLabel("Status").selectOption("approved");
  await verification.getByRole("button", { name: "Save verification" }).click();
  await expect(verification.getByText("Verification saved.")).toBeVisible();

  // While Approved, a checked item is locked: a new value would clear its check (amended 2026-11-20).
  await license.getByLabel("Details").fill("TL-E2E-0043");
  await license.getByRole("button", { name: "Save item" }).click();
  await expect(license.getByText("its checked items are locked")).toBeVisible();
  await page.goto("/admin/agencies");
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Approved");

  // The five surfaces (AC-18): agency page header and trip page block with the "i" explanation; the
  // agency card, the trip cards, and the home agencies spotlight with the plain mark.
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  await visitor.goto(`/agencies/${login.slug}`);
  const header = visitor
    .locator("section")
    .filter({ has: visitor.getByRole("heading", { level: 1 }) })
    .first();
  await expect(header).toContainText(MARK);
  const info = header.getByRole("button", { name: "What Verified Provider means" });
  await expect(info).toHaveAttribute("aria-expanded", "false");
  await info.click();
  await expect(header.getByText(/reviewed this agency's business documents/)).toBeVisible();
  await expect(visitor.getByRole("article").filter({ hasText: trip.title })).toContainText(MARK);
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  await visitor.goto(`/agencies?q=${encodeURIComponent(name)}`);
  await expect(visitor.getByRole("article").filter({ hasText: name })).toContainText(MARK);

  await visitor.goto(`/trips?q=${encodeURIComponent(trip.title)}`);
  await expect(visitor.getByRole("article").filter({ hasText: trip.title })).toContainText(MARK);

  await visitor.goto(`/trips/${trip.slug}`);
  const agencyBlock = visitor.getByRole("region", { name: "About the agency" });
  await expect(agencyBlock).toContainText(MARK);
  await agencyBlock.getByRole("button", { name: "What Verified Provider means" }).focus();
  await visitor.keyboard.press("Tab");
  await visitor.keyboard.press("Shift+Tab");
  await expect(agencyBlock.getByText(/reviewed this agency's business documents/)).toBeVisible();
  await visitor.keyboard.press("Escape");
  await expect(agencyBlock.getByText(/reviewed this agency's business documents/)).toBeHidden();

  // The home agencies spotlight (spec 0013 round 4 moved the partner row's mark here, AC-21).
  await visitor.goto("/");
  await expect(
    visitor
      .getByRole("region", { name: /agencies behind the trips/ })
      .getByRole("article")
      .filter({ hasText: name }),
  ).toContainText(MARK);

  // Arabic: the mark in Arabic, right to left, nothing scrolls sideways (AC-14, AC-18).
  await visitor.goto(`/ar/agencies/${login.slug}`);
  await expect(visitor.getByText("مزوّد موثّق").first()).toBeVisible();
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // Anonymous Data API callers read only `verified_at` (AC-20).
  const agencyRow = await request.get(
    `${base}/rest/v1/agencies?select=id,verified_at&id=eq.${login.agencyId}`,
    { headers },
  );
  expect(agencyRow.ok()).toBe(true);
  expect((await agencyRow.json())[0].verified_at).not.toBeNull();
  for (const table of ["agency_verifications", "agency_verification_items"]) {
    expect((await request.get(`${base}/rest/v1/${table}?select=agency_id`, { headers })).ok()).toBe(
      false,
    );
  }
  const listed = await request.post(`${base}/storage/v1/object/list/verification`, {
    headers: { ...headers, "Content-Type": "application/json" },
    data: { prefix: `${login.agencyId}/` },
  });
  expect(listed.ok() ? await listed.json() : []).toEqual([]);

  // Leaving Approved removes the mark at once (AC-19).
  await page.goto(`/admin/agencies/${login.agencyId}`);
  await verification.getByLabel("Status").selectOption("under_review");
  await verification.getByRole("button", { name: "Save verification" }).click();
  await expect(verification.getByText("Verification saved.")).toBeVisible();
  await visitor.goto(`/en/agencies/${login.slug}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(visitor.getByText(MARK)).toHaveCount(0);

  // Suspended disables the agency (AC-19): the warning first, then its pages are gone, and Enable
  // is refused while the status stays Suspended.
  await page.goto(`/admin/agencies/${login.agencyId}`);
  await verification.getByLabel("Status").selectOption("suspended");
  await expect(verification).toContainText("It has no upcoming confirmed bookings.");
  await verification.getByRole("button", { name: "Save verification" }).click();
  await expect(verification.getByText("Verification saved.")).toBeVisible();
  expect((await visitor.goto(`/en/agencies/${login.slug}`))?.status()).toBe(404);
  expect((await visitor.goto(`/en/trips/${trip.slug}`))?.status()).toBe(404);

  await page.goto(`/admin/agencies/${login.agencyId}`);
  const access = page.getByRole("region", { name: "Access", exact: true });
  await expect(access).toContainText("Verification suspended");
  await access.getByRole("button", { name: "Enable agency" }).click();
  await expect(
    page.getByText("Verification is Suspended. Change the verification status first"),
  ).toBeVisible();

  // Moving off Suspended keeps it disabled and says so; Enable then works (AC-19).
  await page.goto(`/admin/agencies/${login.agencyId}`);
  await verification.getByLabel("Status").selectOption("more_info_required");
  await verification.getByRole("button", { name: "Save verification" }).click();
  await expect(verification.getByText("Verification saved.")).toBeVisible();
  await page.goto(`/admin/agencies/${login.agencyId}`);
  await expect(verification).toContainText("Access is still disabled after the suspension.");
  expect((await visitor.goto(`/en/agencies/${login.slug}`))?.status()).toBe(404);
  await access.getByRole("button", { name: "Enable agency" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agency enabled" })).toBeVisible();
  expect((await visitor.goto(`/en/agencies/${login.slug}`))?.status()).toBe(200);
  await expect(visitor.getByText(MARK)).toHaveCount(0);

  // The audit log names the verbs and the item, never the notes or values (AC-16).
  await page.goto("/admin/audit?entityType=agency_verification");
  await expect(
    page.getByRole("row").filter({ hasText: "agency_verification.approved" }).first(),
  ).toContainText(name);
  await expect(
    page.getByRole("row").filter({ hasText: "agency_verification.suspended" }).first(),
  ).toBeVisible();
  await page.goto("/admin/audit?entityType=agency_verification_item");
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: `${name}, Tourism license` })
      .first(),
  ).toBeVisible();
  const auditText = await page.content();
  expect(auditText).not.toContain("TL-E2E-0042");
  expect(auditText).not.toContain("E2E-NOTE-SECRET");

  // Disable it again so it leaves the home partner row for later runs.
  await page.goto(`/admin/agencies/${login.agencyId}`);
  await access.getByLabel("Reason (required)").fill("E2E: done");
  await access.getByRole("checkbox").check();
  await access.getByRole("button", { name: "Disable agency" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Agency disabled" })).toBeVisible();
});
