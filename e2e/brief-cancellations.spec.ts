import { expect, type Browser, type Page, test } from "@playwright/test";
import { departWithin } from "./support/db";
import {
  fillDetails,
  outboxEmail,
  payAndOpenProvider,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { addDeparture, cairoDate, completeAndPublish, createDraft } from "./support/trips";

// Gate G2, brief §43 tests 8 and 9 at 390px on `next start`, on the fake provider. Owner decision
// 2026-11-30: these tests count when shown through an admin cancelling on the tourist's or the
// agency's behalf (spec 0009 admin cancel); tourist self service cancellation (position 10) comes
// after launch. Test 7 (more than 24 hours ahead: full refund) is e2e/admin-operations.spec.ts.
//
// Tourists cannot book inside the 24 hour sales cutoff, so each journey books a departure five days
// ahead and pays, then time passes (db helper `departWithin`) until the departure is 12 hours away.

type Setup = { visitor: Page; reference: string; editorUrl: string };

async function paidBookingDepartingSoon(
  page: Page,
  browser: Browser,
  label: string,
): Promise<Setup> {
  const agency = await freshAgencyLogin(label);
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, label);
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 10);

  const visitor = await visitorPage(browser);
  const reference = await reserve(visitor, trip.slug, {
    adults: 1,
    seatsLabel: /10 seats available/,
  });
  await fillDetails(visitor, ["Mona Adel"]);
  await payAndOpenProvider(visitor);
  await providerAction(visitor, "Pay");
  await expectPath(visitor, `/bookings/${reference}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Booking confirmed");

  departWithin(reference, 12);
  await expectDepartureSeats(page, trip.editorUrl, { booked: "1", available: "9" });
  await page.goto(`/admin/bookings/${reference}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(reference);
  // Time has passed: the settlement became due (departure minus 24 hours) on the job's run. The
  // panel always says "Eligible from <date>", so the badge itself is checked.
  await expectSettlementDue(page);
  return { visitor, reference, editorUrl: trip.editorUrl };
}

/** The settlement's status badge reads Eligible (never "Not eligible yet"): the agency is owed. */
async function expectSettlementDue(page: Page) {
  const settlement = page.getByRole("region", { name: "Settlement" });
  await expect(settlement.getByText("Eligible", { exact: true })).toBeVisible();
  await expect(settlement).not.toContainText("Not eligible yet");
}

async function confirmCancel(page: Page, reference: string, dialogText: RegExp) {
  const cancel = page.getByRole("region", { name: "Cancel booking" });
  await cancel.getByRole("button", { name: "Cancel booking" }).click();
  const dialog = page.getByRole("dialog", { name: `Cancel ${reference}?` });
  await expect(dialog).toContainText(dialogText);
  await dialog.getByRole("button", { name: "Yes, cancel it" }).click();
}

/** The trip editor's Departures panel: Booked and Available of the one departure (rule 1). */
async function expectDepartureSeats(
  page: Page,
  editorUrl: string,
  seats: { booked: string; available: string },
) {
  await page.goto(editorUrl);
  const row = page.getByRole("region", { name: "Departures" }).locator("tbody tr").first();
  // Columns: departure, status, seats, booked, held, available.
  await expect(row.locator("td").nth(3)).toHaveText(seats.booked);
  await expect(row.locator("td").nth(5)).toHaveText(seats.available);
}

test("brief test 8: a tourist cancelling inside 24 hours gets no refund (admin cancel for the tourist)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const { visitor, reference, editorUrl } = await paidBookingDepartingSoon(page, browser, "late");

  const cancel = page.getByRole("region", { name: "Cancel booking" });
  await cancel.getByLabel("Who is cancelling").selectOption("customer");
  await cancel.getByLabel("Reason (internal)").fill("Tourist changed plans the night before");
  await expect(cancel.getByRole("status")).toContainText(
    "Outcome: no refund (cancelled within 24 hours of departure).",
  );
  // The override stays unticked: the brief's rule alone decides (0 percent).
  await expect(cancel.getByLabel("Refund in full anyway")).not.toBeChecked();
  await confirmCancel(page, reference, /no refund/);
  await expect(cancel.getByText("Booking cancelled. No refund.")).toBeVisible({ timeout: 20_000 });

  // Nothing was refunded, the payment stays Paid, and the agency is still owed (rules 5 and 8).
  await page.reload();
  await expect(page.getByText("Cancelled by tourist").first()).toBeVisible();
  const money = page.getByRole("region", { name: "Payments and refunds" });
  await expect(money).toContainText("Paid, ");
  await expect(money).not.toContainText("Refund pending");
  await expect(money).not.toContainText("Refunded");
  await expectSettlementDue(page);
  await expect(page.getByRole("region", { name: "Settlement" })).not.toContainText("Held");

  // The tourist's booking page and email say no refund applies.
  await visitor.goto(`/bookings/${reference}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("This booking was cancelled");
  await expect(visitor.getByText("Your booking was cancelled at your request.")).toBeVisible();
  await expect(
    visitor.getByText("No refund applies because it was cancelled within 24 hours of departure."),
  ).toBeVisible();
  const email = await outboxEmail(reference, "cancellation");
  expect(email.to).toBe("mona@example.com");
  expect(email.text).toContain("Your booking was cancelled at your request.");
  expect(email.text).toContain(
    "No refund applies because it was cancelled within 24 hours of departure.",
  );
  expect(email.text).not.toMatch(/full refund/i);
  await expectDepartureSeats(page, editorUrl, { booked: "0", available: "10" });

  // One audit entry for the cancel, and no refund or payment refund entry.
  await page.goto(`/admin/audit?booking=${reference}`);
  await expect(
    page.getByRole("row").filter({ hasText: "booking.customer_cancelled" }),
  ).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: /refund\.|payment\.refund/ })).toHaveCount(
    0,
  );
});

test("brief test 9: an agency cancelling gets the tourist a full refund, even inside 24 hours (admin cancel for the agency)", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const { visitor, reference, editorUrl } = await paidBookingDepartingSoon(page, browser, "agcx");

  const cancel = page.getByRole("region", { name: "Cancel booking" });
  // Inside 24 hours the tourist would get nothing; the agency cancelling refunds in full.
  await cancel.getByLabel("Who is cancelling").selectOption("customer");
  await expect(cancel.getByRole("status")).toContainText("Outcome: no refund");
  await cancel.getByLabel("Who is cancelling").selectOption("agency");
  await cancel.getByLabel("Reason (internal)").fill("Agency bus broke down");
  await expect(cancel.getByRole("status")).toContainText("Outcome: full refund of EGP");
  await confirmCancel(page, reference, /full refund/);
  await expect(cancel.getByText("Booking cancelled. Refund requested.")).toBeVisible({
    timeout: 20_000,
  });

  // The fake provider confirms the refund by webhook; only then does the page say Refunded (rule 8).
  await expect
    .poll(
      async () => {
        await page.reload();
        return page.getByRole("region", { name: "Payments and refunds" }).innerText();
      },
      { timeout: 30_000 },
    )
    .toMatch(/Refunded: EGP/);
  await expect(page.getByText("Cancelled by agency").first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Settlement" })).toContainText("Held");
  await expect(page.getByRole("region", { name: "Settlement" })).toContainText("Booking refunded");

  // The tourist's booking page and email say the agency cancelled and the full refund is coming.
  await visitor.goto(`/bookings/${reference}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("This booking was cancelled");
  await expect(visitor.getByText("Your booking was cancelled by the agency.")).toBeVisible();
  await expect(visitor.getByText(/A full refund of EGP\s?1,500 is on its way/)).toBeVisible();
  const email = await outboxEmail(reference, "cancellation");
  expect(email.to).toBe("mona@example.com");
  expect(email.text).toContain("Your booking was cancelled by the agency.");
  expect(email.text).toMatch(/A full refund of EGP\s?1,500 is on its way to your card/);
  await expectDepartureSeats(page, editorUrl, { booked: "0", available: "10" });

  await page.goto(`/admin/audit?booking=${reference}`);
  await expect(page.getByRole("row").filter({ hasText: "booking.agency_cancelled" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "settlement.held" })).toBeVisible();

  await page.goto("/admin/payments?tab=refunded");
  await expect(page.getByRole("row").filter({ hasText: reference })).toBeVisible();
});
