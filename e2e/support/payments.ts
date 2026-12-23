import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { localSql } from "./db";
import { expectPath } from "./staff";
import { visitorAddress } from "./trips";

// Helpers for the payment journeys (spec 0004 slice 05). Payments go through the fake provider's own
// hosted page (`/api/payments/fake/<session>`), which signs XPay shaped webhooks to our real route;
// emails land in the outbox (`EMAIL_PROVIDER=outbox`, set by scripts/e2e.mjs).

export const PHONE = { width: 390, height: 844 };
const OUTBOX = ".outbox";

export type OutboxEmail = {
  kind: string;
  idempotencyKey: string;
  to: string;
  subject: string;
  html: string;
  text: string;
};

/** Every outbox email whose subject names the reference (emails are sent after the response). */
export function outboxFor(reference: string): OutboxEmail[] {
  let files: string[];
  try {
    files = readdirSync(OUTBOX).filter((file) => file.endsWith(".json"));
  } catch {
    return [];
  }
  return files
    .map((file) => JSON.parse(readFileSync(join(OUTBOX, file), "utf8")) as OutboxEmail)
    .filter((email) => email.subject.includes(reference) || email.text.includes(reference));
}

/** Waits until the outbox holds an email of this kind for the reference, and returns it. */
export async function outboxEmail(reference: string, kind: string): Promise<OutboxEmail> {
  await expect
    .poll(() => outboxFor(reference).filter((email) => email.kind === kind).length, {
      timeout: 20_000,
    })
    .toBeGreaterThan(0);
  return outboxFor(reference).find((email) => email.kind === kind)!;
}

/** A tourist's own browser: phone sized, with its own network address (AC-12 limits per address). */
export async function visitorPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: PHONE, extraHTTPHeaders: visitorAddress() });
  return context.newPage();
}

/**
 * Loads a trip page fresh with its booking widget showing and returns the date group. On phones the
 * dates live in the booking sheet (spec 0013 round 4, AC-14), which a `#dates` link opens once the
 * page is interactive, so waiting on a date button also waits for the sheet. The page loads with the
 * hash from the start, as a real link does (setting it after load can race the router's own address
 * write on hydration), and from a blank page so the same trip page still reloads its seats. From
 * `lg` the widget is inline.
 */
export async function openTripDates(
  page: Page,
  slug: string,
  locale: "en" | "ar" = "en",
): Promise<Locator> {
  const ar = locale === "ar";
  await page.goto("about:blank");
  expect((await page.goto(`${ar ? "/ar" : ""}/trips/${slug}#dates`))?.status()).toBe(200);
  return page.getByRole("group", { name: ar ? "اختر موعدًا" : "Choose a date" });
}

const tripIds = new Map<string, string>();

/** A published trip's id by its slug (local database; the slug is checked before it goes in SQL). */
export function tripIdOf(slug: string): string {
  const known = tripIds.get(slug);
  if (known) return known;
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error("Unexpected slug.");
  const out = localSql(`select id as row from public.trips where slug = '${slug}';`);
  const match = /"row":\s*"([0-9a-f-]{36})"/.exec(out);
  if (!match) throw new Error(`No trip for ${slug}.`);
  tripIds.set(slug, match[1]!);
  return match[1]!;
}

/**
 * The seats left on each bookable date, soonest first, from the public departures API the trip page
 * itself calls (anonymous; the same count the hold uses, rule 1). Pages show no seat counts since
 * spec 0019 AC-5 (owner 2026-12-10), so journeys check the numbers here.
 */
export async function publicSeats(page: Page, slug: string): Promise<number[]> {
  const response = await page.request.get(`/api/trips/${tripIdOf(slug)}/departures`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { departures: { available: number }[] };
  return body.departures.map((departure) => departure.available);
}

/** Waits until the public seat counts are exactly these (soonest date first). */
export async function expectSeats(page: Page, slug: string, seats: number[]) {
  await expect.poll(() => publicSeats(page, slug), { timeout: 20_000 }).toEqual(seats);
}

/** The date buttons in an open Dates group (never "Show more dates"). */
export function dateButtons(dates: Locator): Locator {
  return dates.locator("button[aria-pressed]");
}

/**
 * Reserve Now on a trip page for `adults` adults on the first open date; returns the reference.
 * With `seats`, first checks the public count of that date (spec 0019: never shown on the page).
 */
export async function reserve(
  page: Page,
  slug: string,
  options: { adults: number; locale?: "en" | "ar"; seats?: number },
): Promise<string> {
  const ar = options.locale === "ar";
  if (options.seats !== undefined) {
    await expect
      .poll(async () => (await publicSeats(page, slug)).find((n) => n > 0))
      .toBe(options.seats);
  }
  const dates = await openTripDates(page, slug, options.locale);
  await dates.locator("button[aria-pressed]:not([disabled])").first().click();
  for (let i = 1; i < options.adults; i++) {
    await page.getByRole("button", { name: ar ? "زيادة البالغون" : "More Adults" }).click();
  }
  const button = page
    .locator("#dates")
    .getByRole("button", { name: ar ? "احجز الآن" : "Reserve Now" });
  await expect(button).toBeEnabled({ timeout: 20_000 });
  await button.click();
  await expectPath(
    page,
    ar ? /\/ar\/checkout\/BK-[0-9A-HJKMNP-TV-Z]{6}$/ : /\/checkout\/BK-[0-9A-HJKMNP-TV-Z]{6}$/,
  );
  return new URL(page.url()).pathname.split("/").pop() ?? "";
}

/** The checkout form, filled by field name so it works in both languages. */
export async function fillDetails(page: Page, travelers: string[]): Promise<Locator> {
  const form = page.locator("#checkout-form");
  await form.locator('[name="traveler-0"]').fill(travelers[0] ?? "Mona Adel");
  await form.locator('[name="email"]').fill("Mona@Example.com");
  await form.locator('[name="phone"]').fill("+20 100 123 4567");
  await form.locator('[name="nationality"]').selectOption("EG");
  for (let i = 1; i < travelers.length; i++) {
    await form.locator(`[name="traveler-${i}"]`).fill(travelers[i]!);
  }
  return form;
}

/** Pay from the checkout form; lands on the fake provider's hosted page and returns its session. */
export async function payAndOpenProvider(page: Page): Promise<string> {
  await page.locator("#checkout-form").locator('button[type="submit"]').click();
  await page.waitForURL(/\/api\/payments\/fake\/cs_fake_[0-9a-f]+$/, { timeout: 30_000 });
  return new URL(page.url()).pathname.split("/").pop() ?? "";
}

/** One of the fake hosted page's buttons. */
export async function providerAction(
  page: Page,
  label:
    | "Pay"
    | "Pay with saved visa ending in 4242"
    | "Pay without webhook"
    | "Fail"
    | "Cancel"
    | "Deliver the last event again",
) {
  await page.getByRole("button", { name: label, exact: true }).click();
}
