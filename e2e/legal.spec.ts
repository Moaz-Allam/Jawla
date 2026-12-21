import { expect, test } from "@playwright/test";

// The owner's terms, privacy, and cancellation policy pages at 390px, English and Arabic, reachable from the footer.

const PHONE = { width: 390, height: 844 };

test("terms and privacy pages render in both languages and link to each other from the footer", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);

  await page.goto("/en/terms");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("LEAL TERMS AND CONDITIONS");
  await expect(
    page.getByRole("heading", { name: "16.1 Cancellation at least 24 hours before departure" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);

  const footer = page.getByRole("contentinfo");
  await footer.getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("LEAL PRIVACY POLICY");

  // Owner 2026-12-21: a separate Cancellation and Refund Policy, linked from the footer.
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Cancellation and refund policy" })
    .click();
  await expect(page).toHaveURL(/\/cancellation-policy$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "LEAL CANCELLATION AND REFUND POLICY",
  );
  await expect(page.getByRole("heading", { name: "21. REFUNDS" })).toBeVisible();

  await page.goto("/ar/privacy");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("سياسة الخصوصية لمنصة LEAL");
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "الشروط والأحكام" }),
  ).toHaveAttribute("href", "/ar/terms");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
