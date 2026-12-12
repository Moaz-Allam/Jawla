import { expect, test, type Page } from "@playwright/test";
import { completeTrip, localSql } from "./support/db";
import {
  fillDetails,
  outboxEmail,
  outboxFor,
  payAndOpenProvider,
  providerAction,
  reserve,
  visitorPage,
} from "./support/payments";
import { expectPath, freshAgencyLogin, pageAlert, seeded, signIn, unique } from "./support/staff";
import { freshPage, signInWithCode } from "./support/tourists";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0022 at 390px on `next start`, with the fake provider and the email outbox. Reviews are on
// for the whole run (global setup: the switch is one site setting and journeys run in parallel; the
// switch off states are pgTAP `170` and the unit tests). Two bookings on one
// trip complete through the database helper; the one request email goes out once each; the first
// traveller reviews from the email link (refusals, then posts and edits), the second in Arabic from
// My bookings; the rating shows on the trip page, its markup, the card, the comparison, and the
// agency page; the agency replies from the portal; an admin hides the Arabic review, and the
// rating and markup follow. No review text reaches the audit log or the team's alert.

const LINK = /https?:\/\/\S+\/bookings\/BK-\w{6}\/open\?token=[\w-]+/;

type Node = Record<string, unknown>;

async function tripNode(page: Page): Promise<Node> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const graph = (JSON.parse(blocks[0]!) as { "@graph": Node[] })["@graph"];
  return graph.find((node) => Array.isArray(node["@type"]) && node["@type"].includes("Product"))!;
}

async function sendReviewRequests(page: Page) {
  const response = await page.request.post("/api/cron/review-requests", {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  expect(response.status()).toBe(200);
}

/** How many audit entries contain `text` (review text must never be logged, rule 7 note). */
function auditMentions(text: string): number {
  if (!/^[A-Za-z ]+$/.test(text)) throw new Error("Unexpected input.");
  const out = localSql(
    `select count(*)::int as row from public.audit_log a where coalesce(a.old_value::text, '') || coalesce(a.new_value::text, '') like '%${text}%';`,
  );
  const match = /"row":\s*(\d+)/.exec(out);
  if (!match) throw new Error("No count returned.");
  return Number(match[1]);
}

function starLabel(page: Page, name: string) {
  return page.locator("label", { has: page.getByRole("radio", { name, exact: true }) });
}

test("travellers review a completed trip; the rating shows everywhere; the agency replies; an admin hides one (spec 0022)", async ({
  page,
  browser,
}) => {
  test.setTimeout(480_000);
  const id = unique();
  const emailB = `e2e-review-b-${id}@example.com`;

  const agency = await freshAgencyLogin("reviews");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const trip = await createDraft(page, agency.name, "reviews");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(6), 10);

  // Two paid bookings: A in English (lead traveller "Mona Adel Hassan"), B in Arabic with its own
  // email, which later signs in.
  const visitor = await visitorPage(browser);
  const a = await reserve(visitor, trip.slug, { adults: 1, seats: 10 });
  await fillDetails(visitor, ["Mona Adel Hassan"]);
  await payAndOpenProvider(visitor);
  await providerAction(visitor, "Pay");
  await expectPath(visitor, `/bookings/${a}`);
  // Before the trip has happened there is nothing to review.
  await expect(visitor.getByRole("region", { name: "Review your trip" })).toHaveCount(0);

  const arabic = await freshPage(browser);
  const b = await reserve(arabic, trip.slug, { adults: 1, locale: "ar" });
  await fillDetails(arabic, ["Omar Khaled"]);
  await arabic.locator('#checkout-form [name="email"]').fill(emailB);
  await payAndOpenProvider(arabic);
  await providerAction(arabic, "Pay");
  await expectPath(arabic, `/ar/bookings/${b}`);

  // The trip happened three days ago: the operations job completes both bookings.
  completeTrip(a);

  // AC-5: one request email per booking, however often the job runs, in the booking's language,
  // with the booking link at the review card.
  await sendReviewRequests(page);
  await sendReviewRequests(page);
  const request = await outboxEmail(a, "review_request");
  expect(request.subject).toBe(`How was ${trip.title}?`);
  expect(request.text).toContain(
    "This is the only email we'll send you about reviewing this trip.",
  );
  const requestB = await outboxEmail(b, "review_request");
  expect(requestB.to).toBe(emailB);
  expect(requestB.subject).toBe(`كيف كانت ${trip.title}؟`);
  await sendReviewRequests(page);
  expect(outboxFor(a).filter((email) => email.kind === "review_request")).toHaveLength(1);
  expect(outboxFor(b).filter((email) => email.kind === "review_request")).toHaveLength(1);

  // AC-4: from the email link, in a fresh browser. Refusals first (no stars, contact details), then
  // the review, shown as it is public with Edit and Delete; then an edit.
  const link = new URL(request.text.match(LINK)![0]);
  const reader = await visitorPage(browser);
  await reader.goto(`${link.pathname}${link.search}#review`);
  await expectPath(reader, `/bookings/${a}`);
  const card = reader.getByRole("region", { name: "Review your trip" });
  await expect(card).toContainText(
    "Your first name and last initial, the month you travelled, and your review will be public on the trip page.",
  );
  await card.getByLabel("Your review").fill("Lovely day out on the reef.");
  await card.getByRole("button", { name: "Post review" }).click();
  await expect(card.getByText("Choose 1 to 5 stars.").last()).toBeVisible();
  await starLabel(reader, "4 stars").click();
  await expect(card.getByText("4 out of 5")).toBeVisible();
  await card.getByLabel("Your review").fill("Call our guide on 0100 123 4567 for tips.");
  await card.getByRole("button", { name: "Post review" }).click();
  await expect(card.getByText("Please leave out links, emails, and phone numbers.")).toBeVisible();
  await card
    .getByLabel("Your review")
    .fill("Great guide <b>Ali</b>, and the snorkelling was the highlight.");
  await card.getByRole("button", { name: "Post review" }).click();
  const own = reader.getByRole("region", { name: "Your review" });
  await expect(
    own.getByText("Great guide <b>Ali</b>, and the snorkelling was the highlight."),
  ).toBeVisible({
    timeout: 20_000,
  });
  await expect(own).toContainText("Mona H.");
  await expect(own).toContainText(/You can edit or delete it until /);
  await own.getByRole("button", { name: "Edit", exact: true }).click();
  await starLabel(reader, "5 stars").click();
  await own
    .getByLabel("Your review")
    .fill("Great guide <b>Ali</b>, and the snorkelling was the best part.");
  await own.getByRole("button", { name: "Save changes" }).click();
  await expect(
    own.getByText("Great guide <b>Ali</b>, and the snorkelling was the best part."),
  ).toBeVisible({
    timeout: 20_000,
  });
  await expect(own.getByText("Your changes are saved.")).toBeVisible();
  await expect(own).toContainText("Edited");
  expect(await overflowX(reader)).toBeLessThanOrEqual(0);
  await expect(pageAlert(reader)).toHaveCount(0);

  // The team's alerts: the new review with its stars, then the edit with the booking only; both with
  // the admin link, never the text or name.
  await expect
    .poll(() => outboxFor(a).filter((email) => email.kind === "alert").length, { timeout: 20_000 })
    .toBe(2);
  const alerts = outboxFor(a).filter((email) => email.kind === "alert");
  expect(alerts.map((email) => email.subject).sort()).toEqual([
    `Action needed: ${a} new review (4 stars)`,
    `Action needed: ${a} review edited`,
  ]);
  for (const alert of alerts) {
    expect(alert.text).toMatch(new RegExp(`/admin/bookings/${a}`));
    expect(`${alert.subject}\n${alert.text}\n${alert.html}`).not.toMatch(
      /snorkelling|Mona|Great guide/,
    );
  }

  // An Arabic review from My bookings, signed in with the booking's email.
  const tourist = await freshPage(browser);
  await tourist.goto("/ar/sign-in");
  await signInWithCode(tourist, emailB, 1, "ar");
  await tourist.goto("/ar/bookings");
  await tourist.getByRole("link", { name: "قيّم رحلتك" }).click();
  await expectPath(tourist, `/ar/bookings/${b}`);
  const cardB = tourist.getByRole("region", { name: "قيّم رحلتك" });
  await starLabel(tourist, "3 نجوم").click();
  await cardB.getByLabel("رأيك في الرحلة").fill("كان المرشد رائعًا والرحلة منظمة جدًا.");
  await cardB.getByRole("button", { name: "نشر التقييم" }).click();
  await expect(tourist.getByRole("region", { name: "تقييمك" })).toContainText(
    "كان المرشد رائعًا والرحلة منظمة جدًا.",
    { timeout: 20_000 },
  );
  await tourist.goto("/ar/bookings");
  await expect(tourist.getByRole("link", { name: "قيّم رحلتك" })).toHaveCount(0);

  // AC-6, AC-9: the trip page section and its markup carry the same numbers: (5 + 3) / 2.
  await visitor.goto(`/trips/${trip.slug}`);
  const reviews = visitor.getByRole("region", { name: "Reviews", exact: true });
  await expect(reviews).toContainText("4.0 out of 5 · 2 reviews");
  await expect(reviews).toContainText("Mona H.");
  await expect(reviews).toContainText(/Verified booking · Travelled \w+ \d{4}/);
  await expect(
    reviews.getByText("Great guide <b>Ali</b>, and the snorkelling was the best part."),
  ).toBeVisible();
  await expect(reviews.getByText("كان المرشد رائعًا والرحلة منظمة جدًا.")).toHaveAttribute(
    "lang",
    "ar",
  );
  expect((await tripNode(visitor)).aggregateRating).toEqual({
    "@type": "AggregateRating",
    ratingValue: 4,
    reviewCount: 2,
    bestRating: 5,
    worstRating: 1,
  });

  // AC-8: the card line and the comparison row; AC-7: the agency page.
  await visitor.goto(`/agencies/${agency.slug}`);
  // The trip card (the reviews below name the trip too, after "Trip:").
  await expect(
    visitor.getByRole("article").filter({ hasText: trip.title, hasNotText: "Trip:" }),
  ).toContainText("4.0 (2)");
  const agencyReviews = visitor.getByRole("region", { name: "Reviews", exact: true });
  await expect(agencyReviews).toContainText("4.0 out of 5 · 2 reviews");
  await expect(agencyReviews.getByRole("link", { name: trip.title }).first()).toBeVisible();
  await visitor.goto(`/compare?trips=${trip.slug}`);
  await expect(
    visitor.getByRole("row").filter({ has: visitor.getByRole("rowheader", { name: "Rating" }) }),
  ).toContainText("4.0 out of 5 · 2 reviews");

  // AC-10: the agency sees both, replies once, publicly.
  const portal = await freshPage(browser);
  await signIn(portal, agency.email, agency.password);
  await expectPath(portal, "/portal");
  await expect(portal.getByRole("link", { name: "Reviews without your reply: 2" })).toHaveAttribute(
    "href",
    "/portal/reviews?filter=unreplied",
  );
  await portal.goto("/portal/reviews");
  const mona = portal.getByRole("article").filter({ hasText: "Mona H." });
  await mona.getByRole("button", { name: "Reply", exact: true }).click();
  await mona.getByLabel("Your public reply").fill("Thank you, Mona! Ali says hello.");
  await mona.getByRole("button", { name: "Save reply" }).click();
  await expect(mona.getByText("Thank you, Mona! Ali says hello.")).toBeVisible({ timeout: 20_000 });
  await portal.goto("/portal");
  await expect(portal.getByRole("link", { name: "Reviews without your reply: 1" })).toBeVisible();
  await visitor.goto(`/trips/${trip.slug}`);
  await expect(visitor.getByRole("region", { name: "Reviews", exact: true })).toContainText(
    `Reply from ${agency.name}`,
  );

  // AC-11: an admin hides the Arabic review with a reason; the rating and markup follow, and the
  // traveller sees why.
  await page.goto("/admin/reviews");
  const hidden = page.getByRole("article").filter({ hasText: "كان المرشد رائعًا" });
  await expect(hidden).toContainText("the traveller's account");
  await hidden.getByRole("button", { name: "Hide review", exact: true }).click();
  await hidden.getByLabel("Reason").fill("Test: hidden by the e2e journey.");
  await hidden.getByRole("button", { name: "Hide review", exact: true }).click();
  // "Hidden." from the form, then "Hidden" as the card's status once the page refreshes.
  await expect(hidden).toContainText("Hidden", { timeout: 20_000 });
  await page.goto(`/admin/bookings/${a}`);
  await expect(page.getByRole("region", { name: "Review", exact: true })).toContainText(
    "Written with the booking email link: anyone the email was forwarded to can use it.",
  );

  await visitor.goto(`/trips/${trip.slug}`);
  await expect(visitor.getByRole("region", { name: "Reviews", exact: true })).toContainText(
    "5.0 out of 5 · 1 review",
  );
  await expect(visitor.getByText("كان المرشد رائعًا")).toHaveCount(0);
  expect((await tripNode(visitor)).aggregateRating).toMatchObject({
    ratingValue: 5,
    reviewCount: 1,
  });
  await tourist.goto(`/ar/bookings/${b}`);
  await expect(tourist.getByRole("region", { name: "تقييمك" })).toContainText(
    "Test: hidden by the e2e journey.",
  );
  await expect(tourist.getByRole("button", { name: "تعديل" })).toHaveCount(0);

  // Rule 7 note: the audit log names every write but never holds review or reply text.
  expect(auditMentions("snorkelling")).toBe(0);
  expect(auditMentions("Ali says hello")).toBe(0);
});
