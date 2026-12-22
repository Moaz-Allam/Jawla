import { expect, test } from "@playwright/test";
import { localSql } from "./support/db";
import { freshAgencyLogin, seeded, signIn, expectPath } from "./support/staff";
import {
  addDeparture,
  cairoDate,
  completeAndPublish,
  createDraft,
  overflowX,
} from "./support/trips";

// Spec 0005 slice 06b (AC-20 to AC-25) at 390px: rates set by SQL (the hourly job is cloud only), a
// trip at EGP 1,500, the header picker, "about USD 29" on the trip page and the card, the note and
// credit, the price filter in USD (29 finds it, 30 does not), and Arabic. Spec 0016 AC-10, AC-11:
// the picker is a window the size of the screen less a margin, with 32 currency cards in 2 columns
// on phones and more on wide screens; Escape closes it; JPY shows "about JPY".

const PHONE = { width: 390, height: 844 };

test("a visitor picks USD and sees estimates under EGP prices and filters in USD (spec 0005 AC-20 to AC-25)", async ({
  page,
  browser,
}) => {
  // One statement per call: `supabase db query` refuses several commands at once.
  localSql(`
    insert into public.fx_rates (currency, per_egp_e10, source_updated_at, source_next_update_at)
    values ('USD', 190000000, now(), now() + interval '1 day'),
           ('EUR', 175000000, now(), now() + interval '1 day'),
           ('GBP', 150000000, now(), now() + interval '1 day'),
           ('JPY', 31000000000, now(), now() + interval '1 day')
    on conflict (currency) do update
      set per_egp_e10 = excluded.per_egp_e10,
          source_updated_at = excluded.source_updated_at,
          source_next_update_at = excluded.source_next_update_at;
  `);

  const agency = await freshAgencyLogin("currency");
  await signIn(page, seeded.admin.email, seeded.admin.password());
  await expectPath(page, "/admin/agencies");
  const { title, slug } = await createDraft(page, agency.name, "currency");
  await completeAndPublish(page);

  const context = await browser.newContext({ viewport: PHONE });
  const visitor = await context.newPage();

  // EGP by default: no estimate.
  await visitor.goto(`/en/trips/${slug}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(visitor.getByText(/about USD/)).toHaveCount(0);

  // Pick USD in the header (AC-20): back on the same page with the estimate (AC-21) and note (AC-25).
  // The picker shows in the header at every width (owner 2026-12-05: the phone Menu is gone).
  await visitor
    .getByLabel(/Currency: EGP/)
    .filter({ visible: true })
    .click();
  const window = visitor.getByRole("dialog", { name: "Choose a currency" });
  await expect(window).toBeVisible();
  await expect(window.getByRole("button", { pressed: true })).toHaveAccessibleName(
    /^Egyptian Pound/,
  );
  await window.getByRole("button", { name: /^US Dollar/ }).click();
  await expect(visitor).toHaveURL(new RegExp(`/trips/${slug}$`));
  await expect(visitor.getByText("about USD 29").first()).toBeVisible();
  // The picker panel holds the same note, closed (hidden); check the one under the price.
  await expect(
    visitor
      .getByText(/Estimates only: you always pay in EGP/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(
    visitor
      .getByRole("link", { name: "Rates by Exchange Rate API" })
      .filter({ visible: true })
      .first(),
  ).toHaveAttribute("href", "https://www.exchangerate-api.com");
  expect(await overflowX(visitor)).toBe(0);

  // The card shows it too, and the price filter reads USD (AC-24): 29 finds it, 30 does not.
  const words = title.split(" ").slice(-1)[0] ?? title;
  await visitor.goto(`/en/trips?q=${encodeURIComponent(words)}`);
  const card = visitor.getByRole("article").filter({ hasText: title });
  await expect(card.getByText("about USD 29")).toBeVisible();

  await visitor.getByText("Filters").click();
  // Filters apply on change (spec 0013 round 4, AC-22): Enter in the price field sends it.
  await visitor.getByLabel("Min (USD)").fill("29");
  await visitor.getByLabel("Min (USD)").press("Enter");
  await expect(visitor).toHaveURL(/cur=USD/);
  await expect(visitor.getByRole("article").filter({ hasText: title })).toBeVisible();

  await visitor.goto(`/en/trips?q=${encodeURIComponent(words)}&min=30&cur=USD`);
  await expect(visitor.getByRole("article").filter({ hasText: title })).toHaveCount(0);

  // Spec 0016 AC-10, AC-11: the window at 390px. 12px margins, 32 cards in 2 columns, the chosen one
  // pressed and focused; Escape closes it and focus returns to the button. JPY gives "about JPY".
  await visitor.goto(`/en/trips/${slug}`);
  const opener = visitor.getByLabel(/Currency: USD/).filter({ visible: true });
  await opener.click();
  await expect(window).toBeVisible();
  const box = (await window.boundingBox())!;
  expect(Math.round(box.x)).toBe(12);
  expect(Math.round(box.width)).toBe(PHONE.width - 24);
  await expect(window.locator("button[aria-pressed]")).toHaveCount(32);
  await expect(window.getByRole("button", { pressed: true })).toHaveAccessibleName(/^US Dollar/);
  await expect(window.getByRole("button", { pressed: true })).toBeFocused();
  expect(await columns(window)).toBe(2);
  await visitor.keyboard.press("Escape");
  await expect(window).toBeHidden();
  await expect(opener).toBeFocused();
  await opener.click();
  await window.getByRole("button", { name: /^Japanese Yen/ }).click();
  await expect(visitor).toHaveURL(new RegExp(`/trips/${slug}$`));
  await expect(visitor.getByText(/about JPY/).first()).toBeVisible();

  // Arabic keeps the cookie and the EGP price; the estimate reads "حوالي".
  await visitor.goto(`/ar/trips/${slug}`);
  await expect(visitor.getByText(/حوالي/).first()).toBeVisible();
  expect(await overflowX(visitor)).toBe(0);

  // Rates older than 3 days hide every estimate (AC-23).
  // The trip page is cached with the rates it was built with (owner 2026-12-17), so a staff change
  // rebuilds it here; the hourly rebuild does the same in production, and the browser drops a rate
  // past the limit even on a page built before (`display-currency.tsx`).
  localSql(`update public.fx_rates set source_updated_at = now() - interval '4 days';`);
  await addDeparture(page, cairoDate(5), 4);
  await visitor.goto(`/en/trips/${slug}`);
  await expect(visitor.getByText(/about (USD|JPY)/)).toHaveCount(0);
  await visitor
    .getByLabel(/Currency: JPY/)
    .filter({ visible: true })
    .click();
  await expect(
    visitor.getByText(/temporarily unavailable/).filter({ visible: true }),
  ).toBeVisible();

  await context.close();
});

/** How many cards sit in the first row of the "All currencies" grid. */
async function columns(window: import("@playwright/test").Locator): Promise<number> {
  const tops = await window
    .getByRole("region", { name: "All currencies" })
    .getByRole("button")
    .evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    );
  return tops.filter((top) => top === tops[0]).length;
}

test("the currency window on a wide screen: 40px margins and many columns (spec 0016 AC-10)", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const visitor = await context.newPage();
  await visitor.goto("/en/trips");
  await visitor
    .getByRole("banner")
    .getByLabel(/Currency: /)
    .click();
  const window = visitor.getByRole("dialog", { name: "Choose a currency" });
  await expect(window).toBeVisible();
  const box = (await window.boundingBox())!;
  expect(Math.round(box.x)).toBe(40);
  expect(Math.round(box.y)).toBe(40);
  expect(Math.round(box.width)).toBe(1200);
  expect(await columns(window)).toBeGreaterThanOrEqual(5);
  // A click on the margin (the backdrop) closes it.
  await visitor.mouse.click(10, 10);
  await expect(window).toBeHidden();
  await context.close();
});
