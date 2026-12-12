import { expect, type Page, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, seeded, signIn } from "./support/staff";
import { addDeparture, cairoDate, completeAndPublish, createDraft } from "./support/trips";

// Spec 0018 journeys at 390px on `next start`, against a real local Supabase: the structured data a
// page carries matches what it shows, Arabic text reaches the page, its title, and the markup, the
// agency page has its breadcrumb, and a hidden trip's 404 has no markup. Off Vercel the site address
// is `http://localhost:3000`, so URLs are checked by path only.

const PHONE = { width: 390, height: 844 };

type Node = { "@type": string | string[]; [key: string]: unknown };

/** The page's JSON-LD blocks, parsed. */
async function jsonLd(page: Page): Promise<{ "@graph": Node[] }[]> {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  return blocks.map((text) => JSON.parse(text) as { "@graph": Node[] });
}

const typed = (nodes: Node[], type: string) =>
  nodes.find(
    (node) =>
      node["@type"] === type || (Array.isArray(node["@type"]) && node["@type"].includes(type)),
  );

test("a trip page's structured data matches the page in both languages, the agency page has its breadcrumb, and an unpublished trip's 404 has none (spec 0018 AC-2 to AC-7, AC-11 to AC-13)", async ({
  page,
  browser,
}) => {
  const agency = await freshAgencyLogin("seo");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");

  const trip = await createDraft(page, agency.name, "seo");
  await completeAndPublish(page);
  await addDeparture(page, cairoDate(5), 4);

  // English trip page: one block, an offer at exactly the shown price, seats open (AC-2, AC-3).
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(200);
  await expect(visitor.getByText(/EGP\s1,500/).first()).toBeVisible();
  const [english, ...extra] = await jsonLd(visitor);
  expect(extra).toHaveLength(0);
  const tripNode = typed(english!["@graph"], "TouristTrip")!;
  expect(tripNode["@type"]).toEqual(["Product", "TouristTrip"]);
  expect(tripNode.name).toBe(trip.title);
  expect(tripNode.offers).toMatchObject({
    price: "1500.00",
    priceCurrency: "EGP",
    availability: "https://schema.org/InStock",
  });
  expect(tripNode.provider).toMatchObject({ name: agency.name });
  expect(JSON.stringify(english)).not.toMatch(/aggregateRating|"review"/);
  const crumbs = typed(english!["@graph"], "BreadcrumbList")!.itemListElement as {
    name: string;
    item: string;
  }[];
  expect(crumbs.map((crumb) => crumb.name)).toEqual(["Home", "Dahab", trip.title]);
  expect(crumbs[2]!.item).toMatch(new RegExp(`/trips/${trip.slug}$`));

  // Admin: the optional Arabic title and summary (AC-11); the English page keeps its English text.
  const arabicTitle = "رحلة الغطس والوادي في يوم واحد";
  const arabicSummary = "غطس عند الشعاب المرجانية ونزهة في الوادي في يوم سهل.";
  await page.goto(trip.editorUrl);
  const arabic = page.getByRole("region", { name: "Arabic (optional)" });
  await arabic.getByLabel("Arabic title").fill(arabicTitle);
  await arabic.getByLabel("Arabic summary").fill(arabicSummary);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // Arabic trip page: the Arabic title in the h1, the document title, and the markup (AC-12, AC-13).
  expect((await visitor.goto(`/ar/trips/${trip.slug}`))?.status()).toBe(200);
  const heading = visitor.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(arabicTitle);
  await expect(heading).toHaveAttribute("lang", "ar");
  await expect(visitor).toHaveTitle(new RegExp(`^${arabicTitle} \\| `));
  await expect(visitor.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    arabicSummary,
  );
  const [arabicLd] = await jsonLd(visitor);
  const arabicNode = typed(arabicLd!["@graph"], "TouristTrip")!;
  expect(arabicNode.name).toBe(arabicTitle);
  expect(arabicNode.description).toBe(arabicSummary);
  expect(arabicNode.url).toMatch(new RegExp(`/ar/trips/${trip.slug}$`));
  // The English description stays, marked English (each field falls back on its own).
  await expect(
    visitor
      .locator('div[lang="en"]')
      .filter({ hasText: "Morning on the reef with mask and fins." }),
  ).toBeVisible();

  // Opening /ar set next-intl's locale cookie, which sends unprefixed paths to /ar; without it the
  // English page shows its English title (search engines keep no cookies).
  await visitor.context().clearCookies({ name: "NEXT_LOCALE" });
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(200);
  expect(new URL(visitor.url()).pathname).toBe(`/trips/${trip.slug}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(trip.title);

  // Agency page: the visible breadcrumb and an organization with no contact fields (AC-5, AC-6).
  expect((await visitor.goto(`/agencies/${agency.slug}`))?.status()).toBe(200);
  const breadcrumb = visitor.getByRole("navigation", { name: "Breadcrumb" });
  await expect(breadcrumb.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  await expect(breadcrumb.getByRole("link", { name: "Agencies" })).toHaveAttribute(
    "href",
    "/agencies",
  );
  await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(agency.name);
  const [agencyLd] = await jsonLd(visitor);
  const organization = typed(agencyLd!["@graph"], "Organization")!;
  expect(organization.name).toBe(agency.name);
  for (const key of ["telephone", "email", "address", "contactPoint", "employee"]) {
    expect(organization).not.toHaveProperty(key);
  }
  expect(JSON.stringify(agencyLd)).not.toContain(agency.email);
  expect(
    (typed(agencyLd!["@graph"], "BreadcrumbList")!.itemListElement as { name: string }[]).map(
      (crumb) => crumb.name,
    ),
  ).toEqual(["Home", "Agencies", agency.name]);

  // Unpublished: the 404 carries no structured data (AC-7).
  await page.goto(trip.editorUrl);
  await page.getByRole("button", { name: "Hide from the site" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Unpublished." })).toBeVisible();
  expect((await visitor.goto(`/trips/${trip.slug}`))?.status()).toBe(404);
  await expect(visitor.locator('script[type="application/ld+json"]')).toHaveCount(0);
});

test("a page without a photo shares the branded image, served as a PNG (spec 0018 follow up)", async ({
  page,
  request,
}) => {
  await page.setViewportSize(PHONE);
  for (const path of ["/about", "/ar/trips"]) {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /\/share-image\.png$/,
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );
  }
  const image = await request.get("/share-image.png");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toBe("image/png");
});
