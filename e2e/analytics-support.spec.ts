import { expect, type Locator, test } from "@playwright/test";
import {
  type CapturedEvent,
  capturedEvents,
  expectNoPersonalData,
  expectOneEvent,
  posthogDistinctId,
} from "./support/analytics";
import { markBookingCancelled } from "./support/db";
import {
  fillDetails,
  payAndOpenProvider,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { addDeparture, cairoDate, completeAndPublish, createDraft } from "./support/trips";

// Spec 0010 at 390px on `next start`: the support links (AC-1, AC-2) and every browser event of brief
// §38 (AC-5), read from the local ingest sink (AC-4), so nothing reaches PostHog. Events are matched
// on this visitor's PostHog distinct id, because other tests send the same events in parallel.

const SUPPORT = "https://wa.me/201000000099?text=";

/** The decoded WhatsApp message of a support link, after checking it opens our test number. */
async function supportMessage(link: Locator): Promise<string> {
  const href = (await link.getAttribute("href")) ?? "";
  expect(href.startsWith(SUPPORT), href).toBe(true);
  return decodeURIComponent(href.slice(SUPPORT.length));
}

test("support links carry the trip or booking, and every brief §38 browser event fires once without personal data (spec 0010 AC-1, AC-2, AC-4, AC-5)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);

  const agency = await freshAgencyLogin("events");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const other = await createDraft(page, agency.name, "events-b");
  await completeAndPublish(page);
  const trip = await createDraft(page, agency.name, "events");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  const visitor = await visitorPage(browser);

  // Homepage visit, then the trip page (AC-5); the trip page names the trip in its support link (AC-1).
  // The visitor stays on the homepage until its event arrived: leaving at once can drop PostHog's
  // queued batch on a loaded runner.
  await visitor.goto("/");
  const visitorId = await posthogDistinctId(visitor);
  await expectOneEvent("homepage_viewed", { distinct_id: visitorId });
  await visitor.goto(`/trips/${trip.slug}`);
  const viewed = await expectOneEvent("trip_viewed", {
    trip_slug: trip.slug,
    distinct_id: visitorId,
  });
  const tripId = viewed.properties.trip_id;

  const tripSupport = visitor.getByRole("link", { name: "Contact support" });
  const tripText = await supportMessage(tripSupport);
  expect(tripText).toContain(`“${trip.title}”`);
  expect(tripText).toMatch(new RegExp(`https?://[^ ]+/trips/${trip.slug}$`));
  await expect(tripSupport).toHaveAttribute("target", "_blank");

  // Compare started from the trip page toggle, then the comparison page (AC-5).
  await visitor
    .getByRole("button", { name: `Compare: ${trip.title}` })
    .first()
    .click();
  await expectOneEvent("compare_started", { trip_id: tripId, distinct_id: visitorId });
  await visitor.goto(`/compare?trips=${trip.slug},${other.slug}`);
  await expectOneEvent("compare_viewed", { trip_1: tripId, trip_count: 2, distinct_id: visitorId });

  // Agency viewed (AC-5); agency pages carry no agency phone or WhatsApp (AC-2).
  await visitor.goto(`/agencies/${agency.slug}`);
  await expectOneEvent("agency_viewed", { agency_slug: agency.slug, distinct_id: visitorId });

  // Checkout started, then abandoned by Cancel (AC-5); the checkout page links support with the
  // reference (AC-2).
  const abandoned = await reserve(visitor, trip.slug, { adults: 1, seats: 10 });
  await expectOneEvent("checkout_started", { booking_reference: abandoned, trip_id: tripId });
  expect(await supportMessage(visitor.getByRole("link", { name: "Contact support" }))).toContain(
    abandoned,
  );
  await visitor.getByRole("button", { name: "Cancel reservation" }).click();
  await visitor.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(visitor.getByText("Your reservation is cancelled")).toBeVisible();
  await expectOneEvent("checkout_abandoned", { booking_reference: abandoned, reason: "cancelled" });

  // Payment attempted, sent by beacon right before the provider page (AC-5); the booking page links
  // support with the reference once confirmed (AC-2).
  const paid = await reserve(visitor, trip.slug, { adults: 1, seats: 10 });
  await fillDetails(visitor, ["Mona Adel"]);
  await payAndOpenProvider(visitor);
  await expectOneEvent("payment_attempted", { booking_reference: paid, distinct_id: visitorId });
  await providerAction(visitor, "Pay");
  await expectPath(visitor, `/bookings/${paid}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  // What happens next, and beside the cancellation request (spec 0019 AC-13): both carry it.
  const bookingSupport = visitor.getByRole("link", { name: "Contact support" });
  await expect(bookingSupport).toHaveCount(2);
  for (const link of await bookingSupport.all()) {
    expect(await supportMessage(link)).toContain(paid);
  }

  // A cancelled booking (the cancellation page until position 10) still links support (AC-2).
  markBookingCancelled(paid);
  await visitor.reload();
  await expect(visitor.getByRole("heading", { level: 1 })).not.toHaveText("Booking confirmed");
  expect(await supportMessage(visitor.getByRole("link", { name: "Contact support" }))).toContain(
    paid,
  );

  // Arabic trip page: the Arabic message with the /ar address (AC-1).
  await visitor.goto(`/ar/trips/${trip.slug}`);
  const arText = await supportMessage(visitor.getByRole("link", { name: "تواصل مع الدعم" }));
  expect(arText).toContain(`«${trip.title}»`);
  expect(arText).toMatch(new RegExp(`https?://[^ ]+/ar/trips/${trip.slug}$`));

  // Rule 3: nothing this visitor sent carries the traveler's name, email, or phone (AC-5).
  const mine: CapturedEvent[] = (await capturedEvents()).filter(
    (item) => item.properties.distinct_id === visitorId,
  );
  expect(mine.length).toBeGreaterThan(8);
  expectNoPersonalData(mine, ["Mona", "Adel", "1001234567", "100 123 4567", "xample.com"]);
});
