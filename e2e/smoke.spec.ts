import { expect, test } from "@playwright/test";

// Spec 0001 AC-2, AC-17: the home renders in English (LTR) and Arabic (RTL) on a 390px phone.
test("English home renders left-to-right", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Discover and book trusted experiences across Egypt.",
  );
});

test("language switch opens the Arabic home right-to-left", async ({ page }) => {
  await page.goto("/");
  // The header's switch (the footer has one too since spec 0005).
  await page.getByRole("banner").getByRole("link", { name: "العربية" }).click();
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "اكتشف واحجز تجارب موثوقة في جميع أنحاء مصر.",
  );
});

test("unknown paths show the localized not-found page", async ({ page }) => {
  const en = await page.goto("/no-such-page");
  expect(en?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("We couldn't find that page.");

  const ar = await page.goto("/ar/no-such-page");
  expect(ar?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("لم نعثر على هذه الصفحة.");
});

test("no horizontal scroll at 390px in either locale", async ({ page }) => {
  for (const path of ["/", "/ar"]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
  }
});
