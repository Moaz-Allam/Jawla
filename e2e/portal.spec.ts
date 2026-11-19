import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  fillDetails,
  payAndOpenProvider,
  PHONE,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0007 AC-15 at 390px on `next start`, against the local Supabase, with the fake payment
// provider: each journey makes its own agency, a published trip with one 10 seat departure, a
// confirmed booking, and a live hold, then the agency works its portal. Brief test 5 (no seat cut
// below confirmed + held) and brief test 6 (5 more seats show on the public page at once).

/** A cell of a portal table row, by its column name (the `data-label` the phone layout shows). */
function cell(row: Locator, label: string): Locator {
  return row.locator(`td[data-label="${label}"]`);
}

/** Sets up an agency's trip with a confirmed booking for two and a live hold for one. */
async function tripWithBookings(
  page: Page,
  browser: Parameters<typeof visitorPage>[0],
  locale: "en" | "ar",
) {
  const ar = locale === "ar";
  const agency = await freshAgencyLogin(`portal-${locale}`);
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, `portal-${locale}`);
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 10);

  const tourist = await visitorPage(browser);
  const reference = await reserve(tourist, trip.slug, {
    adults: 2,
    locale,
    seatsLabel: ar ? /10 مقاعد متاحة/ : /10 seats available/,
  });
  await fillDetails(tourist, ["Mona Adel", "Karim Adel"]);
  await payAndOpenProvider(tourist);
  await providerAction(tourist, "Pay");
  await expectPath(tourist, ar ? `/ar/bookings/${reference}` : `/bookings/${reference}`);

  const holder = await visitorPage(browser);
  await reserve(holder, trip.slug, {
    adults: 1,
    locale,
    seatsLabel: ar ? /8 مقاعد متاحة/ : /8 seats available/,
  });

  return { agency, trip, reference };
}

test("an agency sees live seats, is refused below the floor, adds 5 seats, and sees its booking (AC-1 to AC-9, AC-15, brief tests 5 and 6)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const { agency, trip, reference } = await tripWithBookings(page, browser, "en");

  // AC-1, AC-15: an admin opening the portal lands in the admin area.
  await page.goto("/portal");
  await expectPath(page, "/admin/agencies");

  const portal = await (await browser.newContext({ viewport: PHONE })).newPage();
  await signIn(portal, agency.email, agency.password);
  await expectPath(portal, "/portal");

  // AC-2, AC-3: the dashboard, with the current section marked and no contact details.
  const nav = portal.getByRole("navigation", { name: "Portal sections" });
  await expect(nav.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const next = portal.getByRole("region", { name: "Next departures" });
  const nextRow = next.locator("tr", { hasText: trip.title });
  await expect(cell(nextRow, "Available")).toHaveText("7");
  const recent = portal.getByRole("region", { name: "Recent bookings" });
  await expect(recent.locator("tr", { hasText: reference })).toContainText("2 adults");
  await expect(recent).not.toContainText("Mona Adel");
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);

  // AC-4, AC-5: the trip list, then the trip's departures with live counts.
  await nav.getByRole("link", { name: "Trips" }).click();
  await expectPath(portal, "/portal/trips");
  await expect(nav.getByRole("link", { name: "Trips" })).toHaveAttribute("aria-current", "page");
  const tripCard = portal.locator("article", { hasText: trip.title });
  await expect(tripCard).toContainText("Published");
  await expect(tripCard).toContainText("EGP 1,500 per person");
  await expect(tripCard.getByRole("link", { name: "View on site" })).toHaveAttribute(
    "href",
    `/trips/${trip.slug}`,
  );
  await tripCard.getByRole("link", { name: "Departures and seats" }).click();
  await expectPath(portal, /\/portal\/trips\/[0-9a-f-]{36}$/);
  const row = portal.locator("tr[data-departure]");
  await expect(cell(row, "Allocated")).toHaveText("10");
  await expect(cell(row, "Confirmed")).toHaveText("2");
  await expect(cell(row, "Held")).toHaveText("1");
  await expect(cell(row, "Available")).toHaveText("7");
  await expect(row).toContainText("Minimum 3 (2 confirmed, 1 held)");
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);

  // AC-7, brief test 5: below confirmed + held is refused with the live numbers; nothing changes.
  const seats = row.getByRole("spinbutton");
  await expect(row.getByRole("button", { name: "Save" })).toBeEnabled();
  await seats.fill("2");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByRole("alert")).toHaveText(
    "You can't go below 3 seats: 2 confirmed and 1 held right now.",
  );
  await expect(seats).toHaveValue("2");
  await expect(cell(row, "Allocated")).toHaveText("10");

  // AC-7: not a whole number from 0 to 500 is refused in the browser.
  await seats.fill("501");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByText("Enter a whole number from 0 to 500.")).toBeVisible();

  // AC-6, brief test 6: 5 more seats, saved, and the public page shows 5 more available at once.
  await seats.fill("10");
  for (let i = 0; i < 5; i++) await row.getByRole("button", { name: "One seat more" }).click();
  await expect(seats).toHaveValue("15");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByRole("status")).toHaveText("Saved.");
  await expect(cell(row, "Allocated")).toHaveText("15");
  await expect(cell(row, "Available")).toHaveText("12");
  const visitor = await visitorPage(browser);
  await visitor.goto(`/trips/${trip.slug}`);
  await expect(
    visitor
      .getByRole("group", { name: "Choose a date" })
      .getByRole("button", { name: /12 seats available/ }),
  ).toBeVisible();

  // AC-8, AC-9: the departure's bookings, with the lead traveler's name and phone, masked.
  await row.getByRole("link", { name: "1 booking" }).click();
  await expectPath(portal, /\/portal\/bookings\?departure=[0-9a-f-]{36}$/);
  await expect(portal.getByText(`Departure: ${trip.title}`)).toBeVisible();
  const booking = portal.locator(`tr[data-reference="${reference}"]`);
  await expect(cell(booking, "Status")).toHaveText("Confirmed");
  await expect(cell(booking, "Adults")).toHaveText("2");
  await expect(cell(booking, "Lead traveler")).toHaveText("Mona Adel");
  await expect(cell(booking, "Phone")).toHaveText("+201001234567");
  await expect(booking.getByText("Mona Adel")).toHaveClass(/ph-no-capture/);
  await expect(booking).not.toContainText("Karim Adel");
  await expect(booking).not.toContainText("example.com");
  await expect(portal.getByText("until 7 days after the trip")).toBeVisible();
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);

  // AC-8: a reference in any case, without BK-, finds the booking; a malformed one matches nothing.
  await portal.goto("/portal/bookings");
  await portal.getByLabel("Booking reference").fill(reference.slice(3).toLowerCase());
  await portal.getByRole("button", { name: "Show bookings" }).click();
  await expect(portal.locator(`tr[data-reference="${reference}"]`)).toBeVisible();
  await portal.getByLabel("Booking reference").fill("BK-OOOOOO");
  await portal.getByRole("button", { name: "Show bookings" }).click();
  await expect(portal.getByText("No bookings match.")).toBeVisible();
  await portal.getByRole("link", { name: "Clear filters" }).first().click();
  await expectPath(portal, "/portal/bookings");

  // AC-5: a trip that is not the agency's shows the portal's own 404.
  const missing = await portal.goto("/portal/trips/00000000-0000-4000-8000-000000000000");
  expect(missing?.status()).toBe(404);
  await expect(portal.getByRole("heading", { level: 1 })).toHaveText("Not in your portal");
  await expect(nav).toBeVisible();

  // AC-10: the agency's profile, read only, with the login form below.
  await nav.getByRole("link", { name: "Agency" }).click();
  await expectPath(portal, "/portal/profile");
  await expect(portal.getByRole("region", { name: "Public profile" })).toContainText(agency.name);
  await expect(portal.getByRole("region", { name: "Private contacts" })).toContainText(
    "To change these, message the Leal team.",
  );
  await expect(portal.getByLabel("Your name")).toHaveValue(agency.displayName);
});

test("the Arabic portal: right to left, seats refused and saved in Arabic, the booking with its contact, no sideways scroll (AC-2, AC-6, AC-7, AC-9, AC-14, AC-15)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const { agency, trip, reference } = await tripWithBookings(page, browser, "ar");

  const portal = await (await browser.newContext({ viewport: PHONE })).newPage();
  await signIn(portal, agency.email, agency.password, "ar");
  await expectPath(portal, "/ar/portal");
  await expect(portal.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);

  const nav = portal.getByRole("navigation", { name: "أقسام البوابة" });
  await nav.getByRole("link", { name: "الرحلات" }).click();
  await expectPath(portal, "/ar/portal/trips");
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);
  await portal
    .locator("article", { hasText: trip.title })
    .getByRole("link", { name: "المواعيد والمقاعد" })
    .click();
  await expectPath(portal, /\/ar\/portal\/trips\/[0-9a-f-]{36}$/);
  const row = portal.locator("tr[data-departure]");
  await expect(cell(row, "المتاح")).toHaveText("7");
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);

  const seats = row.getByRole("spinbutton");
  await expect(row.getByRole("button", { name: "حفظ" })).toBeEnabled();
  await seats.fill("0");
  await row.getByRole("button", { name: "حفظ" }).click();
  await expect(row.getByRole("alert")).toHaveText(
    "لا يمكن أن يقل عدد المقاعد عن 3: 2 مؤكد و1 محجوز مؤقتًا الآن.",
  );
  await expect(cell(row, "المخصص")).toHaveText("10");

  await seats.fill("15");
  await row.getByRole("button", { name: "حفظ" }).click();
  await expect(row.getByRole("status")).toHaveText("تم الحفظ.");
  await expect(cell(row, "المتاح")).toHaveText("12");

  await row.getByRole("link", { name: "حجز واحد" }).click();
  await expectPath(portal, /\/ar\/portal\/bookings\?departure=[0-9a-f-]{36}$/);
  const booking = portal.locator(`tr[data-reference="${reference}"]`);
  await expect(cell(booking, "الحالة")).toHaveText("مؤكد");
  await expect(cell(booking, "المسافر الرئيسي")).toHaveText("Mona Adel");
  await expect(cell(booking, "الهاتف")).toHaveText("+201001234567");
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);

  await nav.getByRole("link", { name: "الوكالة" }).click();
  await expectPath(portal, "/ar/portal/profile");
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);
});
