import { expect, test } from "@playwright/test";
import { dateButtons, expectSeats, openTripDates } from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { completeAndPublish, createDraft, overflowX } from "./support/trips";

// Spec 0004 slice 03 at 390px on `next start`, against the local Supabase: an admin adds dated
// departures with seats, lowers one, cancels one, and sets a child price; tourists see real dates and
// seats in English and Arabic, and the live total for adults and children.

const PHONE = { width: 390, height: 844 };

/** The Cairo calendar date `days` from now, `YYYY-MM-DD` (departures are always Cairo time). */
function cairoDate(days: number): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date(Date.now() + days * 86_400_000))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

test("admin adds, lowers, and cancels departures; tourists see dates and live seats in English and Arabic (spec 0004 AC-2, AC-3, AC-5, AC-6, AC-7, AC-8, AC-9)", async ({
  page,
  browser,
}) => {
  const agency = await freshAgencyLogin("departures");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "departures");
  await completeAndPublish(page);

  // AC-8: a child price with its age.
  await page.getByLabel("Child price per person (EGP)").fill("900");
  await page.getByLabel("Children up to age").fill("11");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // AC-2: three dates at once, one time, one seat count.
  const panel = page.getByRole("region", { name: "Departures" });
  await expect(panel.getByText("No departures yet.")).toBeVisible();
  await panel.getByLabel("Date 1", { exact: true }).fill(cairoDate(5));
  await panel.getByRole("button", { name: "Add another date" }).click();
  await panel.getByLabel("Date 2", { exact: true }).fill(cairoDate(6));
  await panel.getByRole("button", { name: "Add another date" }).click();
  await panel.getByLabel("Date 3", { exact: true }).fill(cairoDate(7));
  await panel.getByLabel("Departure time (Egypt time)").fill("07:00");
  await panel.getByLabel("Seats per departure").fill("10");
  await panel.getByRole("button", { name: "Add departures" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "3 departures added." })).toBeVisible();
  const rows = panel.locator("tbody tr");
  await expect(rows).toHaveCount(3);

  // AC-2: a date that already exists is refused and named; nothing is saved.
  await panel.getByLabel("Date 1", { exact: true }).fill(cairoDate(5));
  await panel.getByRole("button", { name: "Add departures" }).click();
  await expect(panel.getByRole("alert")).toContainText("at this time already exists");
  await expect(rows).toHaveCount(3);

  // AC-3: lower the first departure to 3 seats.
  await rows.nth(0).getByRole("button", { name: "Edit" }).click();
  await panel.getByLabel("Seats", { exact: true }).fill("3");
  await panel.getByRole("button", { name: "Save changes" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // AC-5: cancel the third; it moves behind "Show past and cancelled".
  await rows.nth(2).getByRole("button", { name: "Cancel departure" }).click();
  await panel.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Departure cancelled." })).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(panel.getByRole("button", { name: "Show past and cancelled (1)" })).toBeVisible();

  // AC-7, AC-8: the tourist sees two dates and the child price; the real seats (3, then 10) are in
  // the public API the page reads, never on the page (spec 0019 AC-5, owner 2026-12-10).
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  await expectSeats(visitor, trip.slug, [3, 10]);
  const dates = await openTripDates(visitor, trip.slug);
  await expect(dates.getByRole("button")).toHaveCount(2);
  await expect(visitor.locator("article").first()).not.toContainText(/seats? (available|left)/i);
  // Exact: the footer line also mentions Egypt time (spec 0013 added the footer to trip pages).
  await expect(visitor.getByText("Egypt time", { exact: true })).toBeVisible();
  await expect(visitor.getByText(/EGP\s900 per child \(up to age 11\)/).first()).toBeVisible();

  // AC-9: pick the date with 10 seats; 2 adults and 1 child cost EGP 3,900 (1,500 × 2 + 900).
  await dateButtons(dates).nth(1).click();
  await expect(dateButtons(dates).nth(1)).toHaveAttribute("aria-pressed", "true");
  await visitor.getByRole("button", { name: "More Adults" }).click();
  await visitor.getByRole("button", { name: "More Children" }).click();
  // `.first()`: the phone bar repeats the total once a date is chosen (spec 0013 AC-14).
  await expect(visitor.getByText(/EGP\s3,900/).first()).toBeVisible();
  await expect(visitor.getByText("for 3 travelers")).toBeVisible();
  await expect(visitor.getByText("Age 12 and over")).toBeVisible();
  // Owner (2026-12-10): each travelers row carries its price per person (no price block in the card).
  await expect(visitor.getByText(/^Age 12 and over · EGP\s1,500 each$/)).toBeVisible();
  await expect(visitor.getByText(/^Up to age 11 · EGP\s900 each$/)).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Fewer Adults" })).toBeEnabled();
  // Slice 04: Reserve Now opens once the Turnstile check (test keys locally) gives a token.
  await expect(visitor.locator("#dates").getByRole("button", { name: "Reserve Now" })).toBeEnabled({
    timeout: 20_000,
  });
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);

  // Arabic: right to left, both dates, and no seat count (spec 0019 AC-5).
  const datesAr = await openTripDates(visitor, trip.slug, "ar");
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(dateButtons(datesAr)).toHaveCount(2);
  for (const button of await dateButtons(datesAr).all()) {
    await expect(button).not.toContainText(/مقعد|مقاعد/);
  }
  // Exact: the footer line also mentions Egypt time (spec 0013).
  await expect(visitor.getByText("بتوقيت مصر", { exact: true })).toBeVisible();
  expect(await overflowX(visitor)).toBeLessThanOrEqual(0);
});
