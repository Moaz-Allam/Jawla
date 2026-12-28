import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import { localSql } from "./db";
import { unique } from "./staff";

// Helpers for the trip journeys (spec 0003). These trips are the ones from before the standard form
// (spec 0031): the draft is a row, since nobody can start one any more, and the rest goes through the
// real admin editor, the browser upload, and publishing. trip-form.spec.ts covers the form.

export const FIXTURE_PHOTO = fileURLToPath(new URL("../fixtures/trip-photo.jpg", import.meta.url));

/** Adds a draft from before the form for the agency, opens its editor, and returns its title and slug. */
export async function createDraft(page: Page, agencyName: string, label: string) {
  const id = unique();
  const title = `E2E ${label} trip ${id}`;
  const slug = `e2e-${label}-trip-${id}`;
  const text = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const out = localSql(`insert into public.trips (agency_id, destination_id, title, slug)
    select a.id, d.id, ${text(title)}, ${text(slug)}
    from public.agencies a, public.destinations d
    where a.name = ${text(agencyName)} and d.slug = 'dahab'
    returning id;`);
  const tripId = /[0-9a-f-]{36}/.exec(out)?.[0];
  if (!tripId) throw new Error(`No draft was added for ${agencyName}.`);
  await page.goto(`/admin/trips/${tripId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  return { title, slug, editorUrl: page.url() };
}

/** Fills every field publishing needs, uploads the fixture photo, saves, and publishes. */
export async function completeAndPublish(page: Page) {
  await expect(page.getByRole("button", { name: "Save changes" })).toBeEnabled();
  await page.locator('input[type="file"][accept*="image/jpeg"]').setInputFiles(FIXTURE_PHOTO);
  await expect(page.getByText(/trip-photo\.jpg: Upload complete\./)).toBeVisible({
    timeout: 20_000,
  });

  await page
    .getByLabel("Summary", { exact: true })
    .fill("Snorkel the reef and walk the canyon in one easy day.");
  await page
    .getByLabel("What to expect", { exact: true })
    .fill("Morning on the reef with mask and fins.\n\nAfternoon walk in the canyon.");
  await page.getByLabel("Price per person (EGP)", { exact: true }).fill("1500");
  // The duration choice is a styled label around a visually hidden radio: click it like a user.
  await page.locator('label:has(input[name="durationMode"][value="hours"])').click();
  await expect(page.getByRole("radio", { name: "Hours" })).toBeChecked();
  await page.getByRole("spinbutton", { name: "Hours" }).fill("8");
  await page.getByLabel("Meeting point", { exact: true }).fill("Dahab Lighthouse");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  await expect(page.getByText("Everything needed to publish is in place.")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Published. The public page is live." }),
  ).toBeVisible();
}

/** Horizontal overflow of the current page in CSS pixels (0 when nothing scrolls sideways). */
export function overflowX(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** The Cairo calendar date `days` from now, `YYYY-MM-DD` (departures are always Cairo time). */
export function cairoDate(days: number): string {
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

/** Adds one departure through the editor's Departures panel (spec 0004 AC-2). */
export async function addDeparture(
  page: Page,
  date: string,
  seats: number,
  /** Spec 0024: the date's own adult price in whole EGP; left empty it follows the trip. */
  prices: { adultPriceEgp?: string } = {},
) {
  const panel = page.getByRole("region", { name: "Departures" });
  await panel.getByLabel("Date 1", { exact: true }).fill(date);
  await panel.getByLabel("Departure time (Egypt time)").fill("07:00");
  await panel.getByLabel("Seats per departure").fill(String(seats));
  await panel.getByLabel("Price per adult (EGP, optional)").fill(prices.adultPriceEgp ?? "");
  await panel.getByRole("button", { name: "Add departures" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "1 departure added." })).toBeVisible();
}

/**
 * A visitor's own network address from the IPv6 documentation range, one /64 per context, so the
 * per address Reserve Now limits (spec 0004 AC-12) never mix parallel or repeated runs. Locally the
 * app reads `x-real-ip`; on Vercel the platform overwrites it with the real address.
 */
export function visitorAddress(): Record<string, string> {
  const group = () => Math.floor(Math.random() * 0xffff).toString(16);
  return { "x-real-ip": `2001:db8:${group()}:${group()}::1` };
}
