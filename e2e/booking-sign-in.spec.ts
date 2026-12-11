import { expect, test } from "@playwright/test";
import {
  capturedEvents,
  expectNoPersonalData,
  expectOneEvent,
  posthogDistinctId,
} from "./support/analytics";
import {
  fillDetails,
  outboxEmail,
  payAndOpenProvider,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn, unique } from "./support/staff";
import { accountMenu, freshPage, signInWithCode } from "./support/tourists";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0020 at 390px on `next start`, against the local Supabase, with the email outbox: a guest
// books, and the confirmation email's "Sign in and save my details" signs them in on another device
// with one press, lands on the homepage, and keeps the booking's details for next time; the link
// works once, a changed or expired one signs no one in, and the usual sign in is offered instead. A
// tourist with no upcoming trip sees "Explore destinations" on My bookings and Settings (Arabic).

const BUTTON = "Sign in and save my details";
const FAILED = "This link has expired or was already used.";

/** The confirmation email's sign in link, as a path on the app under test. */
function signInLinkOf(text: string): string {
  const link =
    /https?:\/\/\S+\/bookings\/BK-[0-9A-Z]{6}\/sign-in\/open\?token=\d{10}\.[\w-]{43}/.exec(
      text,
    )?.[0];
  if (!link) throw new Error("No sign in link in the confirmation email.");
  const url = new URL(link);
  return url.pathname + url.search;
}

test("the confirmation email signs the guest in once, keeps their details, and lands on the homepage (spec 0020 AC-1 to AC-5, AC-7)", async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const email = `e2e-booking-link-${unique()}@example.com`;

  const agency = await freshAgencyLogin("blink");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "blink");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  // A guest books: no account.
  const visitor = await visitorPage(browser);
  const reference = await reserve(visitor, trip.slug, { adults: 1, seats: 10 });
  await fillDetails(visitor, ["Mona Adel"]);
  await visitor.locator('#checkout-form [name="email"]').fill(email);
  await payAndOpenProvider(visitor);
  await providerAction(visitor, "Pay");
  await expectPath(visitor, `/bookings/${reference}`);

  // AC-1: the button and how long it works.
  const confirmation = await outboxEmail(reference, "confirmation");
  expect(confirmation.to).toBe(email);
  expect(confirmation.text).toContain(`${BUTTON}: `);
  expect(confirmation.text).toContain("It works once, within 1 hour of this email");
  const link = signInLinkOf(confirmation.text);
  expect(link.startsWith(`/bookings/${reference}/sign-in/open?token=`)).toBe(true);

  // Spec 0012 AC-10: a staff session never uses the page (and opening it spends nothing).
  await page.goto(link);
  await expect(page).toHaveURL(/\/admin/);

  // AC-2: opening the page (twice) uses nothing; only the press does.
  const tourist = await freshPage(browser);
  // Security review 2026-12-10: the token moves into a cookie and leaves the address; the page names
  // the email the button signs in with; no referrer.
  const landed = await tourist.goto(link);
  await expectPath(tourist, `/bookings/${reference}/sign-in`);
  expect(tourist.url()).not.toContain("token=");
  expect(landed?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(tourist.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await expect(tourist.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(tourist.getByRole("heading", { level: 1 })).toHaveText(
    "Sign in and save your details",
  );
  await expect(tourist.locator("main")).toContainText("You'll sign in with this email:");
  await expect(tourist.locator("main [data-ph-mask]")).toHaveText(email);
  await tourist.reload();
  const press = tourist.locator("main").getByRole("button", { name: BUTTON });
  await expect(press).toBeEnabled({ timeout: 20_000 });
  expect(await overflowX(tourist)).toBeLessThanOrEqual(0);
  const touristId = await posthogDistinctId(tourist);
  await press.click();

  // AC-5: the homepage, signed in with the booking's email.
  await expectPath(tourist, "/");
  await expect(accountMenu(tourist, "en")).toBeVisible({ timeout: 20_000 });
  await accountMenu(tourist, "en").click();
  await expect(tourist.getByRole("banner").locator("[data-ph-mask]")).toHaveText(email);
  await tourist.keyboard.press("Escape");
  await expectOneEvent("tourist_signed_in", { distinct_id: touristId, method: "booking_email" });
  // The link's token never reaches analytics (the page view's address is scrubbed).
  const signature = link.split(".").pop()!;
  expectNoPersonalData(
    (await capturedEvents()).filter((item) => item.properties.distinct_id === touristId),
    [signature, "Mona Adel", "1001234567"],
  );

  // AC-4: Settings holds the booking's details. AC-6: with a trip ahead, no Explore button.
  await tourist.goto("/account");
  const details = tourist
    .locator("section")
    .filter({ has: tourist.getByRole("heading", { name: "Your details" }) });
  await expect(details.getByLabel("Full name")).toHaveValue("Mona Adel");
  await expect(details.getByLabel("Phone or WhatsApp")).toHaveValue("+201001234567");
  await expect(details.getByLabel("Nationality")).toHaveValue("EG");
  await expect(
    tourist.locator("main").getByRole("link", { name: "Explore destinations" }),
  ).toHaveCount(0);
  await tourist.goto("/bookings");
  await expect(tourist.locator("main").getByRole("listitem")).toHaveCount(1);
  await expect(tourist.locator("main").getByRole("listitem")).toContainText(reference);
  await expect(
    tourist.locator("main").getByRole("link", { name: "Explore destinations" }),
  ).toHaveCount(0);

  // AC-3: once only. AC-7: the usual sign in is offered instead.
  const other = await freshPage(browser);
  await other.goto(link);
  await other.locator("main").getByRole("button", { name: BUTTON }).click();
  await expect(other.locator("main").getByRole("alert")).toHaveText(new RegExp(`^${FAILED}`));
  await expect(accountMenu(other, "en")).toHaveCount(0);

  // A changed signature, a passed expiry, and a malformed token fail on the page, with no button and
  // no email shown.
  for (const changed of [
    link.replace(/\.[\w-]{43}$/, `.${"A".repeat(43)}`),
    link.replace(/token=\d{10}/, "token=1000000000"),
    link.replace(/token=.*$/, "token=nonsense"),
  ]) {
    await other.goto(changed);
    await expect(other.locator("main").getByRole("alert")).toHaveText(new RegExp(`^${FAILED}`));
    await expect(other.locator("main").getByRole("button", { name: BUTTON })).toHaveCount(0);
    await expect(other.locator("main")).not.toContainText(email);
  }
  await other.locator("main").getByRole("link", { name: "Sign in with your email" }).click();
  await expectPath(other, "/sign-in");
  await expect(accountMenu(other, "en")).toHaveCount(0);

  await visitor.context().close();
  await tourist.context().close();
  await other.context().close();
});

test("with no upcoming trip, My bookings and Settings offer Explore destinations, in Arabic (spec 0020 AC-6)", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const email = `e2e-explore-${unique()}@example.com`;
  const tourist = await freshPage(browser);
  await tourist.goto("/ar/sign-in");
  await signInWithCode(tourist, email, 1, "ar");
  await expectPath(tourist, "/ar/bookings");

  const main = tourist.locator("main");
  await expect(main).toContainText("لا توجد حجوزات لهذا البريد بعد.");
  await expect(main.getByRole("link", { name: "استكشف الوجهات" })).toHaveAttribute(
    "href",
    "/ar/destinations",
  );
  expect(await overflowX(tourist)).toBeLessThanOrEqual(0);

  await tourist.goto("/ar/account");
  const trips = tourist
    .locator("section")
    .filter({ has: tourist.getByRole("heading", { name: "رحلاتك" }) });
  await expect(trips).toContainText("لا توجد رحلات مؤكدة قادمة بعد.");
  expect(await overflowX(tourist)).toBeLessThanOrEqual(0);
  await trips.getByRole("link", { name: "استكشف الوجهات" }).click();
  await expectPath(tourist, "/ar/destinations");

  await tourist.context().close();
});
