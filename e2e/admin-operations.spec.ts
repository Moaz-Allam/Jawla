import { expect, type Page, test } from "@playwright/test";
import { makeSettlementEligible } from "./support/db";
import {
  expectSeats,
  fillDetails,
  outboxEmail,
  payAndOpenProvider,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { addDeparture, cairoDate, completeAndPublish, createDraft } from "./support/trips";

// Spec 0009 AC-16 at 390px on `next start`, on the fake provider: two bookings are paid; an admin
// finds one by reference and by email, adds a note, and cancels it for the tourist more than 24
// hours ahead: the full refund is requested, then refunded by the fake webhook, the seats come back,
// the settlement is held, and the tourist gets the cancellation email. The other booking's settlement
// is made due (db helper, never the 15 minute schedule) and marked settled with a reference.

async function confirmedBooking(page: Page, slug: string, seats: number): Promise<string> {
  const reference = await reserve(page, slug, { adults: 1, seats });
  await fillDetails(page, ["Mona Adel"]);
  await payAndOpenProvider(page);
  await providerAction(page, "Pay");
  await expectPath(page, `/bookings/${reference}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");
  return reference;
}

test("an admin finds, notes, and cancels a booking with a refund, and marks another agency payout settled (spec 0009 AC-1 to AC-16)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);

  const agency = await freshAgencyLogin("ops");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin");
  const trip = await createDraft(page, agency.name, "ops");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 10);

  const visitor = await visitorPage(browser);
  const cancelled = await confirmedBooking(visitor, trip.slug, 10);
  const settled = await confirmedBooking(visitor, trip.slug, 9);

  // Search (AC-1): by reference without BK- in lower case, and by the lead email.
  await page.goto(`/admin/bookings?reference=${cancelled.slice(3).toLowerCase()}`);
  // Admin dashboard phase 1 (#69): the count reads "results", holds included.
  await expect(page.getByRole("heading", { name: "1 result", exact: true })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: cancelled });
  await expect(row).toContainText("Confirmed");
  await expect(row).toContainText(trip.title);
  await page.goto(`/admin/bookings?customer=MONA%40example.com&agency=${agency.agencyId}`);
  await expect(page.getByRole("row").filter({ hasText: cancelled })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: settled })).toBeVisible();

  // Detail and a note (AC-3, AC-10).
  await page.getByRole("link", { name: cancelled }).click();
  await expectPath(page, `/admin/bookings/${cancelled}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(cancelled);
  await expect(page.getByText("mona@example.com")).toBeVisible();
  const notes = page.getByRole("region", { name: "Internal notes" });
  await notes.getByLabel("New note").fill("Tourist called: <b>family emergency</b>.");
  await notes.getByRole("button", { name: "Add note" }).click();
  await expect(notes.getByText("Note added.")).toBeVisible();
  await expect(notes.getByText("Tourist called: <b>family emergency</b>.")).toBeVisible();
  const settlement = page.getByRole("region", { name: "Settlement" });
  await expect(settlement).toContainText("Not eligible yet");

  // Cancel for the tourist more than 24 hours ahead: full refund (AC-11 to AC-13).
  const cancel = page.getByRole("region", { name: "Cancel booking" });
  await cancel.getByLabel("Who is cancelling").selectOption("customer");
  await cancel.getByLabel("Reason (internal)").fill("Family emergency");
  await expect(cancel.getByRole("status")).toContainText("Outcome: full refund of EGP");
  await cancel.getByRole("button", { name: "Cancel booking" }).click();
  const dialog = page.getByRole("dialog", { name: `Cancel ${cancelled}?` });
  await expect(dialog).toContainText("full refund");
  await dialog.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(cancel.getByText("Booking cancelled. Refund requested.")).toBeVisible({
    timeout: 20_000,
  });

  // The fake provider confirms the refund by webhook; the page then says Refunded (rule 8).
  await expect
    .poll(
      async () => {
        await page.reload();
        return page.getByRole("region", { name: "Payments and refunds" }).innerText();
      },
      { timeout: 30_000 },
    )
    .toMatch(/Refunded: EGP/);
  await expect(page.getByText("Cancelled by tourist").first()).toBeVisible();
  await expect(page.getByText(/Recorded by/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Settlement" })).toContainText("Held");
  await expect(page.getByRole("region", { name: "Settlement" })).toContainText("Booking refunded");

  // Seats are back for sale (rule 1; counts read from the public API, spec 0019), and the tourist
  // got the email.
  await expectSeats(visitor, trip.slug, [9]);
  const email = await outboxEmail(cancelled, "cancellation");
  expect(email.to).toBe("mona@example.com");
  expect(email.text).toContain("Your booking was cancelled at your request.");
  expect(email.text).toMatch(/A full refund of EGP\s?1,500 is on its way to your card/);

  // The audit filter lists only this booking's entries.
  await page.goto(`/admin/audit?booking=${cancelled}`);
  await expect(page.getByText(`Showing every change to booking ${cancelled}`)).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "booking.customer_cancelled" }),
  ).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "settlement.held" })).toBeVisible();

  // The other booking's settlement becomes due and is marked settled (AC-6, AC-8, AC-9).
  makeSettlementEligible(settled);
  await page.goto(`/admin/settlements?agency=${agency.agencyId}`);
  await expect(
    page.getByText(new RegExp(`Eligible for ${agency.name}: EGP\\s?1,500 \\(1 booking\\)`)),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: `Select ${settled}` }).check();
  await page.getByLabel("Action").selectOption("settle");
  await page.getByLabel("Payout reference").fill("TX-E2E-1");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Settlement updated.")).toBeVisible();
  await page.goto(`/admin/bookings/${settled}`);
  await expect(page.getByRole("region", { name: "Settlement" })).toContainText("Settled");
  await expect(page.getByRole("region", { name: "Settlement" })).toContainText(
    "reference TX-E2E-1",
  );

  // Payments view (AC-4).
  await page.goto("/admin/payments?tab=refunded");
  await expect(page.getByRole("row").filter({ hasText: cancelled })).toBeVisible();
});

// AC-16 also asks for desktop: the three operations pages at 1280 pixels, with their filters and
// navigation in place.
test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 }, hasTouch: false });

  test("the admin operations pages work at desktop width (spec 0009 AC-1, AC-4, AC-9, AC-16)", async ({
    page,
  }) => {
    await signIn(page, seeded.admin.email, seeded.admin.password());
    await expectPath(page, "/admin");
    const nav = page.getByRole("navigation", { name: "Admin" });
    await nav.getByRole("link", { name: /^Bookings/ }).click();
    await expectPath(page, "/admin/bookings");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bookings");
    // Exact: the "Quick status" navigation (#69) also has "status" in its name.
    await expect(page.getByLabel("Status", { exact: true })).toBeVisible();
    await nav.getByRole("link", { name: "Payments" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Payments");
    await expect(page.getByRole("link", { name: /^All \(\d+\)$/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await nav.getByRole("link", { name: /^Settlements/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settlements");
    await expect(page.getByLabel("Status")).toHaveValue("ELIGIBLE");
    await expect(page.getByRole("region", { name: "Totals across all agencies" })).toContainText(
      "Owed now",
    );
  });

  // Admin dashboard plan, phase 1: the Overview home, its period links, and the bookings quick status.
  test("the Overview shows key numbers, what needs attention, and what agencies are owed", async ({
    page,
  }) => {
    await signIn(page, seeded.admin.email, seeded.admin.password());
    await expectPath(page, "/admin");
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const numbers = page.getByRole("region", { name: "Key numbers" });
    for (const label of [
      "Booked value",
      "Commission kept",
      "Confirmed bookings",
      "Average booking",
      "Checkout conversion",
      "Cancellation rate",
    ]) {
      await expect(numbers.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(numbers.getByRole("link", { name: "30 days" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await numbers.getByRole("link", { name: "7 days" }).click();
    await expect(page).toHaveURL(/\/admin\?range=7d$/);
    await expect(numbers.getByRole("link", { name: "7 days" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("region", { name: "Needs attention" })).toBeVisible();
    const customers = page.getByRole("region", { name: "Customers so far" });
    for (const label of ["Signed up", "Paid for a booking"]) {
      await expect(customers.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole("region", { name: "Owed to agencies" })).toContainText("Owed now");

    await nav.getByRole("link", { name: /^Bookings/ }).click();
    await page
      .getByRole("navigation", { name: "Quick status" })
      .getByRole("link", { name: "Confirmed" })
      .click();
    await expect(page).toHaveURL(/status=CONFIRMED/);
    await expect(page.getByLabel("Status", { exact: true })).toHaveValue("CONFIRMED");
  });
});
