import { expect, test } from "@playwright/test";

// Spec 0013 (customer pages redesign).

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  // AC-7: under reduced motion nothing moves and nothing is hidden; the hero heading is whole at once.
  test("the home heading shows every word at once, in both languages", async ({ page }) => {
    for (const path of ["/", "/ar"]) {
      await page.goto(path);
      const words = page.locator("h1 [data-word]");
      expect(await words.count(), `words on ${path}`).toBeGreaterThan(1);
      const hidden = await words.evaluateAll(
        (nodes) =>
          nodes.filter((node) => {
            const style = getComputedStyle(node);
            return style.opacity !== "1" || style.animationName !== "none";
          }).length,
      );
      expect(hidden, `hidden or animated words on ${path}`).toBe(0);
    }
  });
});

// AC-1, AC-3, AC-8: customer pages carry the public surface and its fonts; staff pages carry neither,
// and the revealed heading is named by its whole sentence.
test("customer pages use the public surface, staff pages do not", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('[data-surface="public"]')).toHaveCount(1);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Meet Egypt, As Promised",
    }),
  ).toBeVisible();
  const displayFont = await page
    .locator("h1")
    .evaluate((node) => getComputedStyle(node).fontFamily);
  // The reference's heading face: Inter Display (Inter's optical size axis), spec 0013.
  expect(displayFont).toMatch(/Inter/);

  await page.goto("/login");
  await expect(page.locator("[data-surface]")).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const families = await page.evaluate(() =>
    [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family),
  );
  expect(families.join(",")).not.toMatch(/Stack Sans|Source Serif|Amiri/);
});

// Spec 0013 round 2: the pages added from the reference render in both languages at 390px.
test("destinations, about, and contact pages render in both languages without sideways scroll", async ({
  page,
}) => {
  const pages = [
    [
      "/en/destinations",
      "Where will your curiosity take you?",
      "/ar/destinations",
      "إلى أين يأخذك فضولك؟",
    ],
    [
      "/en/about",
      "There is more to the world than what we know",
      "/ar/about",
      "في العالم أكثر مما نعرف",
    ],
    ["/en/contact", "People before transactions", "/ar/contact", "الناس قبل المعاملات"],
  ] as const;
  for (const [en, enTitle, ar, arTitle] of pages) {
    for (const [path, title] of [
      [en, enTitle],
      [ar, arTitle],
    ] as const) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
    }
  }
});

// Owner 2026-12-05: from 1280 pixels the header lists the pages itself (the logo goes home; spec
// 0016 AC-1: "Sign in" replaced "Find a trip"); no Menu there.
test("the header links reach every customer page on wide screens", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("button", { name: "Menu" })).toBeHidden();
  const nav = banner.getByRole("navigation", { name: "Site pages" });
  for (const name of ["Destinations", "Agencies", "Compare", "About", "Contact"]) {
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(banner.getByRole("link", { name: /Find a trip/ })).toHaveCount(0);
  await expect(banner.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/sign-in?next=%2F",
  );
  await nav.getByRole("link", { name: "Contact", exact: true }).click();
  await expect(page).toHaveURL(/\/contact$/);
});

// Owner 2026-12-10: below 1280 pixels the Menu is back, in the place of the phone search icon: it
// opens search trips and every page the wide header lists, and the header still fits 390 pixels.
test("the phone Menu reaches search and every customer page", async ({ page }) => {
  for (const [path, names, menu] of [
    ["/contact", ["Destinations", "Agencies", "Compare", "About", "Contact"], "Menu"],
    ["/ar/about", ["الوجهات", "الوكالات", "المقارنة", "من نحن", "تواصل معنا"], "القائمة"],
  ] as const) {
    await page.goto(path);
    const banner = page.getByRole("banner");
    const button = banner.getByRole("button", { name: menu });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const list = banner.getByRole("navigation", { name: /Site pages|صفحات الموقع/ });
    await expect(list.getByRole("link")).toHaveCount(names.length + 1);
    for (const name of names) {
      await expect(list.getByRole("link", { name, exact: true })).toBeVisible();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
  }
  await page.getByRole("banner").getByRole("button", { name: "القائمة" }).click();
  await page
    .getByRole("banner")
    .getByRole("navigation", { name: "صفحات الموقع" })
    .getByRole("link", { name: "الوجهات", exact: true })
    .click();
  await expect(page).toHaveURL(/\/ar\/destinations$/);
  await page.getByRole("banner").getByRole("button", { name: "القائمة" }).click();
  await page.getByRole("link", { name: "ابحث عن رحلات" }).click();
  await expect(page).toHaveURL(/\/ar\/trips$/);
});
