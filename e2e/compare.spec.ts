import { expect, type Locator, type Page, test } from "@playwright/test";
import { localSql } from "./support/db";
import { PHONE, visitorPage } from "./support/payments";
import { unique } from "./support/staff";
import { overflowX } from "./support/trips";

// Spec 0008 AC-10 (brief test 10) at 390px on `next start`: trips seeded straight into the local
// database in one statement, through the guards: drafts, a photo each (a Storage object record and its
// media row; the file itself is not uploaded, so covers show a broken image here), then published. Four
// published trips with different facts and one unpublished trip, all of a fresh agency.

type Seeded = { id: string; slugs: { a: string; b: string; c: string; d: string; hidden: string } };

function seedTrips(): Seeded {
  const id = unique();
  const slug = (key: string) => `e2e-cmp-${key}-${id}`;
  const slugs = { a: slug("a"), b: slug("b"), c: slug("c"), d: slug("d"), hidden: slug("u") };
  localSql(`
    do $seed$
    declare
      v_agency uuid;
      v_trip record;
      v_path text;
      v_dest uuid := (select id from public.destinations where slug = 'dahab');
    begin
      insert into public.agencies (slug, name) values ('e2e-cmp-${id}', 'E2E Compare ${id}') returning id into v_agency;
      insert into public.trips (agency_id, destination_id, slug, title, summary, status, price_per_person_piasters,
        child_price_per_person_piasters, child_max_age, duration_hours, incl_transport, incl_meals, incl_accommodation,
        itinerary, extra_costs, pickup_area, first_published_at, published_at)
      values
        (v_agency, v_dest, '${slugs.a}', 'Alpha reef ${id}', 'Reef day', 'draft', 150000, 90000, 11, 8,
          'included', 'not_included', null, '[{"title":"Snorkel the reef"},{"title":"Lunch on the beach"}]', '[]',
          'Dahab Lighthouse', null, null),
        (v_agency, v_dest, '${slugs.b}', 'Bravo canyon ${id}', 'Canyon day', 'draft', 200000, null, null, 6,
          'included', 'included', null, '[]',
          '[{"label":"Park fee","mandatory":true,"per":"person","amount_piasters":20000}]',
          'Asala', null, null),
        (v_agency, v_dest, '${slugs.c}', 'Charlie desert ${id}', 'Desert night', 'draft', 120000, null, null, 5,
          null, null, null, '[]', '[]', 'Desert camp', null, null),
        (v_agency, v_dest, '${slugs.d}', 'Delta lagoon ${id}', 'Lagoon day', 'draft', 180000, null, null, 7,
          'not_included', null, 'included', '[]', '[]', 'Lagoon parking', null, null),
        (v_agency, v_dest, '${slugs.hidden}', 'Hidden trip ${id}', 'Not public', 'draft', 100000, null, null, 4,
          null, null, null, '[]', '[]', 'Town centre', null, null);
      update public.trips set description = summary where agency_id = v_agency;
      for v_trip in select id, slug from public.trips where agency_id = v_agency order by slug loop
        v_path := 'trips/' || v_trip.id || '/' || gen_random_uuid() || '.jpg';
        -- Spec 0027: the guard checks the confirmed media ledger (the file itself is never read).
        insert into private.media_objects (name, content_type, byte_size, confirmed_at)
          values (v_path, 'image/jpeg', 1000, now());
        insert into public.trip_media (trip_id, kind, storage_path, width, height, position)
          values (v_trip.id, 'photo', v_path, 800, 600, 0);
        update public.trips set status = 'published' where id = v_trip.id;
      end loop;
      update public.trips set status = 'unpublished' where slug = '${slugs.hidden}';
      insert into public.departures (trip_id, departs_at, allocated_seats)
      select t.id, now() + v.days * interval '1 day', v.seats
      from (values ('${slugs.a}', 5, 10), ('${slugs.a}', 6, 2), ('${slugs.b}', 5, 8), ('${slugs.d}', 5, 1))
        as v(slug, days, seats)
      join public.trips t on t.slug = v.slug;
      -- A new departure needs a seat; lowering it to 0 makes the sold out date.
      update public.departures set allocated_seats = 0
        where trip_id = (select id from public.trips where slug = '${slugs.d}');
    end
    $seed$;
  `);
  return { id, slugs };
}

const title = (key: "a" | "b" | "c" | "d", id: string) =>
  ({ a: "Alpha reef", b: "Bravo canyon", c: "Charlie desert", d: "Delta lagoon" })[key] + ` ${id}`;

/** A row header whose label starts with this text (a note such as "Egypt time" may follow it). */
function rowHeader(page: Page, rowLabel: string): Locator {
  return page.getByRole("rowheader", { name: new RegExp(`^${rowLabel}`) });
}

/** The table's cell for a row label and a column (0 based, in address order). */
function cell(page: Page, rowLabel: string, column: number): Locator {
  return page
    .getByRole("row")
    .filter({ has: rowHeader(page, rowLabel) })
    .getByRole("cell")
    .nth(column);
}

test("a tourist picks trips, the fourth replaces the oldest, compares, removes one, and meets a hidden trip (AC-1 to AC-8, AC-10, brief test 10)", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const { id, slugs } = seedTrips();
  const page = await visitorPage(browser);

  // AC-1, AC-3: three picks from the listing; the bar counts them.
  await page.goto(`/trips?q=${id}`);
  for (const key of ["a", "b", "c"] as const) {
    const toggle = page.getByRole("button", { name: `Compare: ${title(key, id)}` });
    await expect(toggle).toBeEnabled();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  }
  const bar = page.getByRole("region", { name: "Your comparison" });
  await expect(bar).toContainText("3 of 3 picked");
  expect(await overflowX(page)).toBeLessThanOrEqual(0);

  // AC-2: a fourth from its trip page replaces the oldest, with the notice under the toggle.
  await page.goto(`/trips/${slugs.d}`);
  const pageToggle = page.getByRole("button", { name: `Compare: ${title("d", id)}` });
  await expect(pageToggle).toBeEnabled();
  await pageToggle.click();
  await expect(pageToggle).toHaveAttribute("aria-pressed", "true");
  // The visible notice beside the toggle (the page's status region announces the same text, so the
  // visible copy is the one hidden from screen readers).
  await expect(
    page.getByRole("main").locator('p[aria-hidden="true"]', {
      hasText: `Replaced ${title("a", id)} with ${title("d", id)}. You can compare up to 3 trips.`,
    }),
  ).toBeVisible();

  // AC-3: on phones the booking bar carries "Compare (3)".
  await page.getByRole("link", { name: "Compare (3)" }).click();
  await expect(page).toHaveURL(new RegExp(`/compare\\?trips=${slugs.b},${slugs.c},${slugs.d}$`));

  // AC-5: every row, in address order, from the database with trip page wording.
  await expect(page.getByRole("columnheader")).toHaveText([
    title("b", id),
    title("c", id),
    title("d", id),
  ]);
  await expect(cell(page, "Price", 0)).toContainText("per person");
  await expect(cell(page, "Mandatory fees paid on site", 0)).toContainText("Park fee");
  await expect(cell(page, "Mandatory fees paid on site", 0)).toContainText("per person");
  await expect(cell(page, "Mandatory fees paid on site", 1)).toHaveText("None");
  await expect(cell(page, "Duration", 0)).toHaveText("6 hours");
  await expect(cell(page, "Transportation", 0)).toHaveText("Included");
  await expect(cell(page, "Transportation", 1)).toHaveText("Not stated");
  await expect(cell(page, "Transportation", 2)).toHaveText("Not included");
  await expect(cell(page, "Meals", 0)).toHaveText("Included");
  await expect(cell(page, "Accommodation", 2)).toHaveText("Included");
  await expect(cell(page, "Main activities", 0)).toHaveText("Not stated");
  await expect(cell(page, "Meeting point", 0)).toHaveText("Asala");
  await expect(cell(page, "Meeting point", 1)).toHaveText("Desert camp");
  await expect(cell(page, "Key inclusions", 0)).toContainText("Transport");
  await expect(cell(page, "Cancellation policy", 0)).toContainText("Free cancellation until");
  // Spec 0019 AC-6: dates and times only, never a seat count, and no "Current availability" row.
  await expect(cell(page, "Available dates", 0).locator("time")).toHaveCount(1);
  await expect(cell(page, "Available dates", 0)).not.toContainText(/seat/i);
  await expect(cell(page, "Available dates", 1)).toHaveText("No dates available yet");
  await expect(cell(page, "Available dates", 2)).toHaveText("Sold out");
  await expect(rowHeader(page, "Current availability")).toHaveCount(0);
  await expect(page.getByText("Swipe to see more")).toBeVisible();
  expect(await overflowX(page)).toBeLessThanOrEqual(0);

  // AC-7: the table scrolls inside its own region to the third trip.
  // Brief test 10: the row labels stay readable at the left edge while the trips scroll under them.
  const region = page.getByRole("region", { name: "Comparison table" });
  const label = rowHeader(page, "Price");
  const before = await label.boundingBox();
  await region.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
  await expect(page.getByRole("columnheader").nth(2)).toBeInViewport();
  const after = await label.boundingBox();
  expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
  expect(after?.x ?? -1).toBeLessThan(40);

  // AC-5: Remove takes the trip out of the address (and the stored picks).
  await page.getByRole("link", { name: `Remove ${title("c", id)} from the comparison` }).click();
  await expect(page).toHaveURL(new RegExp(`/compare\\?trips=${slugs.b},${slugs.d}$`));
  await expect(page.getByRole("columnheader")).toHaveCount(2);

  // AC-4: a hidden trip in a shared link is dropped with a notice.
  await page.goto(`/compare?trips=${slugs.b},${slugs.hidden}`);
  await expect(page.getByText("One trip is no longer available and was removed.")).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveText([title("b", id)]);
  await expect(page.getByRole("link", { name: "Add another trip" })).toBeVisible();

  // AC-5: the trip with an itinerary and a child price, read row by row.
  await page.goto(`/compare?trips=${slugs.a},${slugs.b}`);
  await expect(cell(page, "Agency", 0)).toHaveText(`E2E Compare ${id}`);
  await expect(cell(page, "Destination", 0)).toHaveText("Dahab");
  await expect(cell(page, "Price", 0)).toContainText("per adult");
  await expect(cell(page, "Price", 0)).toContainText("per child (up to age 11)");
  await expect(cell(page, "Main activities", 0)).toContainText("Snorkel the reef");
  await expect(cell(page, "Main activities", 0)).toContainText("Lunch on the beach");
  await expect(cell(page, "Available dates", 0).locator("time").first()).toBeVisible();
  await expect(cell(page, "Available dates", 0)).not.toContainText(/seat/i);
  await expect(rowHeader(page, "Available dates")).toContainText("Egypt time");

  // AC-10: back on the listing the bar reflects the removal.
  await page.goto(`/trips?q=${id}`);
  await expect(bar).toContainText("2 of 3 picked");
  await expect(page.getByRole("button", { name: `Compare: ${title("c", id)}` })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("the Arabic comparison: right to left, labels sticky at the right, scrolls to the third trip, no sideways page scroll (AC-7, AC-10)", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { slugs } = seedTrips();
  const page = await (await browser.newContext({ viewport: PHONE })).newPage();

  await page.goto(`/ar/compare?trips=${slugs.a},${slugs.b},${slugs.d}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("columnheader")).toHaveCount(3);
  // Spec 0019: dates and times only, no seat counts.
  await expect(cell(page, "المواعيد المتاحة", 0).locator("time").first()).toBeVisible();
  await expect(cell(page, "المواعيد المتاحة", 0)).not.toContainText(/مقعد|مقاعد/);
  await expect(cell(page, "السعر", 0)).toContainText("للبالغ");
  expect(await overflowX(page)).toBeLessThanOrEqual(0);

  const region = page.getByRole("region", { name: "جدول المقارنة" });
  const label = rowHeader(page, "السعر");
  const before = await label.boundingBox();
  await region.evaluate((element) => element.scrollTo({ left: -element.scrollWidth }));
  await expect(page.getByRole("columnheader").nth(2)).toBeInViewport();
  const after = await label.boundingBox();
  // The label column stays put at the right edge while the trips scroll under it.
  expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
  expect((after?.x ?? 0) + (after?.width ?? 0)).toBeGreaterThan(PHONE.width - 40);
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
});
