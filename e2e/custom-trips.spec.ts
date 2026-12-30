import { expect, type Locator, type Page, test } from "@playwright/test";
import { localSql, resetSignInEmailCap } from "./support/db";
import { outboxEmail, payAndOpenProvider, providerAction, visitorPage } from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn, unique } from "./support/staff";
import { signInWithCode } from "./support/tourists";
import { cairoDate, FIXTURE_PHOTO, overflowX } from "./support/trips";

// Spec 0033 (custom trips) at 390px in English and Arabic: a signed in traveler asks for a trip, an agency
// that works there gets the email and sends an offer, the traveler gets theirs, opens the offer, books it,
// and pays through the fake provider; the agency and the admin find the booking. An admin removes a request.
// The switch stays in its test mode with this file's own agency, so no other journey sees custom trips; the
// ways in from home, the trips list, and the account menu are covered by unit tests (entry.test.tsx,
// account-control.test.tsx).

test.describe.configure({ mode: "serial" });

type Agency = Awaited<ReturnType<typeof freshAgencyLogin>>;
let agency: Agency;

test.beforeAll(async () => {
  agency = await freshAgencyLogin("custom");
  // One statement for each call: the CLI prepares what it runs.
  localSql(`insert into public.agency_destinations (agency_id, destination_id)
    select '${agency.agencyId}', d.id from public.destinations d where d.slug in ('luxor', 'aswan');`);
  localSql(
    `update public.site_settings set custom_trips = 'test', custom_trips_test_agency_id = '${agency.agencyId}' where id;`,
  );
});

test.afterAll(() => {
  localSql(
    "update public.site_settings set custom_trips = 'off', custom_trips_test_agency_id = null where id;",
  );
});

// A place shows its English name until an admin adds the Arabic one.
const PLACES = [/Luxor|الأقصر/, /Aswan|أسوان/];

const words = {
  en: {
    path: "",
    title: "Custom trips",
    addOwn: "Add your own idea",
    idea: "Your idea 1",
    own: "Birthday dinner on a boat",
    send: "Send to agencies",
    sentTo: /^Sent to 1 agency/,
    open: /^See the full offer/,
    book: "Book this offer",
    booked: "Booking confirmed",
  },
  ar: {
    path: "/ar",
    title: "رحلات حسب الطلب",
    addOwn: "أضف فكرة من عندك",
    idea: "فكرتك 1",
    own: "عشاء عيد ميلاد على مركب",
    send: "أرسل إلى الوكالات",
    sentTo: /وكالة/,
    open: /^اعرض العرض كاملًا/,
    book: "احجز هذا العرض",
    booked: "تم تأكيد الحجز",
  },
} as const;

/** What the agency answers beyond the request; the form itself is spec 0031's journey (trip-form.spec.ts). */
const DRAFT = {
  ...{
    city: "cairo",
    length: "overnight",
    nights: 2,
    stay: "hotel4",
    start: "07:00",
    end: "20:00",
  },
  ...{ groupMax: 2, groupMin: 2, languages: ["en"], minAge: 0, effort: "easy" },
  ...{ audience: ["couples"], notSuitable: ["everyone"], shopping: "no", join: "hotel" },
  ...{ vehicle: "car", ac: "yes", driveMinutes: 480, drinks: "water", photography: "no" },
  meals: ["breakfast", "lunch", "dinner", "snack"].map((id) => ({ id, cost: "extra" })),
  stops: [
    {
      ...{ place: "karnak", day: 1, minutes: 120, ticket: "extra", ticketEgp: 600, main: true },
      doing: [{ id: "guided_visit", cost: "included" }],
    },
    {
      ...{ place: "philae", day: 2, minutes: 120, ticket: "included" },
      doing: [{ id: "guided_visit", cost: "included" }],
    },
    {
      ...{ place: "elephantine", day: 3, minutes: 60, ticket: "free" },
      doing: [{ id: "walk", cost: "included" }],
    },
  ],
  ...{ bring: ["id", "hat", "comfy", "sunscreen"], notAllowed: ["nothing"] },
  ...{ priceBasis: "person", price: 5000, own: [{ n: 1, cost: "included" }] },
};

/** Ticks a chip or box: the input sits inside its label. */
const tick = (main: Locator, selector: string) => main.locator(`label:has(${selector})`).click();

/** A traveler signs in on the way to the form, asks for two nights, and lands on Custom trips. */
async function ask(page: Page, locale: "en" | "ar") {
  const w = words[locale];
  const email = `e2e-custom-${unique()}@example.com`;
  resetSignInEmailCap();
  await page.goto(`${w.path}/custom-trips/new`);
  await expectPath(page, /\/sign-in\?/);
  await signInWithCode(page, email, 1, locale);
  await expectPath(page, `${w.path}/custom-trips/new`);

  const main = page.locator("main");
  await main.locator('[name="tripDate"]').fill(cairoDate(40));
  await main.locator('[name="nights"]').selectOption("2");
  await main.locator('[name="city"]').selectOption("cairo");
  for (const place of PLACES)
    await main.locator('label:has(input[name="place"])').filter({ hasText: place }).click();
  await tick(main, 'input[name="groupType"][value="couple"]');
  await tick(main, 'input[name="activity"][value="guided_visit"]');
  await main.getByRole("button", { name: w.addOwn }).click();
  await main.getByLabel(w.idea).fill(w.own);
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
  await main.getByRole("button", { name: w.send }).click();

  await expectPath(page, new RegExp(`${w.path}/custom-trips$`));
  await expect(page.getByRole("heading", { level: 1, name: w.title })).toBeVisible();
  await expect(main.getByText(w.sentTo)).toBeVisible();
  const out = localSql(`select r.id as row from public.custom_requests r
    join auth.users u on u.id = r.user_id where u.email = '${email}';`);
  const requestId = /"row":\s*"([0-9a-f-]{36})"/.exec(out)?.[1];
  if (!requestId) throw new Error("The request was not saved.");
  return { email, requestId };
}

/** The agency opens the request from its list, adds the photos, and sends its offer. */
async function sendOffer(portal: Page, requestId: string): Promise<string> {
  const draft = JSON.stringify(DRAFT).replaceAll("'", "''");
  const out = localSql(`insert into public.custom_offers (request_id, agency_id, draft_answers)
    values ('${requestId}', '${agency.agencyId}', '${draft}') returning id as row;`);
  const offerId = /"row":\s*"([0-9a-f-]{36})"/.exec(out)?.[1];
  if (!offerId) throw new Error("The draft was not saved.");

  await portal.goto("/portal/custom-trips");
  await portal.locator(`a[href$="/portal/custom-trips/${requestId}"]`).click();
  await expect(portal.getByRole("heading", { level: 1, name: "Your offer" })).toBeVisible();
  // Everything else is answered, so the form opens at the photos.
  await portal
    .getByLabel("Add photos")
    .setInputFiles([FIXTURE_PHOTO, FIXTURE_PHOTO, FIXTURE_PHOTO]);
  await expect(portal.getByText(/^3 photos\./)).toBeVisible({ timeout: 30_000 });
  await portal.getByRole("button", { name: "Go to the check page" }).click();
  await portal.getByRole("button", { name: "Send the offer" }).click();
  await expect(portal.getByText("The offer is with the traveler")).toBeVisible({ timeout: 20_000 });
  expect(await overflowX(portal)).toBeLessThanOrEqual(0);
  return offerId;
}

for (const locale of ["en", "ar"] as const) {
  const w = words[locale];

  test(`a traveler asks, compares, books, and pays (${locale}, spec 0033)`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    const visitor = await visitorPage(browser);
    const { email, requestId } = await ask(visitor, locale);

    // AC-22: the agency is told at once, in both languages, and never who asked or what they typed.
    const told = await outboxEmail(requestId, "custom_request");
    expect(told.to).toBe(agency.email);
    expect(told.text).toContain("Luxor");
    expect(told.html).toContain('lang="ar" dir="rtl"');
    expect(told.text).toContain(`/ar/portal/custom-trips/${requestId}`);
    expect(told.html + told.text).not.toContain(email);
    expect(told.html + told.text).not.toContain(w.own);

    const portal = await visitorPage(browser);
    await signIn(portal, agency.email, agency.password);
    await expectPath(portal, "/portal");
    const offerId = await sendOffer(portal, requestId);

    // AC-23: the traveler's email, in the request's language, opens the offer.
    const news = await outboxEmail(offerId, "custom_offers");
    expect(news.to).toBe(email);
    expect(news.text).toContain(`${w.path}/custom-trips`);
    expect(news.text).toContain(agency.name);

    await visitor.goto(`${w.path}/custom-trips`);
    await visitor.getByRole("link", { name: w.open }).click();
    const panel = visitor.getByRole("dialog");
    // An idea the price covers stands in the highlights and in the list of what is included.
    await expect(panel.getByText(w.own).first()).toBeVisible();
    expect(await overflowX(visitor)).toBeLessThanOrEqual(0);
    await panel.getByRole("button", { name: w.book }).click();

    await expectPath(visitor, /\/checkout\/BK-[0-9A-HJKMNP-TV-Z]{6}$/);
    const reference = new URL(visitor.url()).pathname.split("/").pop()!;
    const form = visitor.locator("#checkout-form");
    await expect(form.locator('[name="email"]')).toHaveValue(email);
    await form.locator('[name="traveler-0"]').fill("Mona Adel");
    await form.locator('[name="traveler-1"]').fill("Karim Adel");
    await form.locator('[name="phone"]').fill("+20 100 123 4567");
    await form.locator('[name="nationality"]').selectOption("EG");
    expect(await overflowX(visitor)).toBeLessThanOrEqual(0);
    await payAndOpenProvider(visitor);
    await expect(visitor.getByText(/Amount: EGP 10,000/)).toBeVisible();
    await providerAction(visitor, "Pay");
    await expectPath(visitor, `/bookings/${reference}`);
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(w.booked);

    // AC-17, AC-18: the request made room for the next one; the agency has the whole trip.
    await visitor.goto(`${w.path}/custom-trips`);
    await expect(
      visitor.locator("main").locator('a[href$="/custom-trips/new"]').first(),
    ).toBeVisible();
    const booked = await outboxEmail(reference, "agency");
    expect(booked.to).toBe(agency.email);
    expect(booked.html + booked.text).not.toContain(email);
    await portal.goto(`/portal/custom-trips/${requestId}`);
    await expect(
      portal.getByRole("heading", { level: 1, name: "Booked custom trip" }),
    ).toBeVisible();

    // AC-24: the admin reads the request with what became of it.
    await signIn(page, seeded.admin.email, seeded.admin.password());
    await expectPath(page, "/admin");
    await page.goto(`/admin/custom-trips/${requestId}`);
    await expect(page.getByText(email)).toBeVisible();
    await expect(page.getByRole("link", { name: `Booking ${reference}` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove request" })).toHaveCount(0);
  });
}

test("an admin removes a request with a reason (spec 0033 AC-24)", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const visitor = await visitorPage(browser);
  const { email, requestId } = await ask(visitor, "en");

  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  await page.goto("/admin/custom-trips?status=OPEN");
  const row = page.getByRole("row").filter({ hasText: email });
  await expect(row).toContainText("0 from 1 agency");
  await row.getByRole("link").first().click();
  await expectPath(page, `/admin/custom-trips/${requestId}`);
  await page.getByRole("button", { name: "Remove request" }).click();
  await page.getByLabel("Reason").fill("Not a real trip");
  await page.getByRole("button", { name: "Remove request" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove request" })).toHaveCount(0);

  await visitor.goto("/custom-trips");
  await expect(visitor.getByRole("link", { name: "Ask for a trip" })).toBeVisible();
});
