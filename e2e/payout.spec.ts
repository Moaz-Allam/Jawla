import { expect, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, signIn } from "./support/staff";

// Spec 0028: the required payout step. Sample numbers belong to nobody (all zeros).

for (const locale of ["en", "ar"] as const) {
  test(`a new agency says where to be paid before its portal opens (${locale})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const prefix = locale === "ar" ? "/ar" : "";
    const agency = await freshAgencyLogin(`payout-${locale}`, { payout: false });
    await signIn(page, agency.email, agency.password, locale);

    // Every section but Bookings leads to the step.
    await expectPath(page, `${prefix}/portal/payout`);
    await page.goto(`${prefix}/portal/trips`);
    await expectPath(page, `${prefix}/portal/payout`);
    await page.goto(`${prefix}/portal/bookings`);
    await expectPath(page, `${prefix}/portal/bookings`);
    await page.goto(`${prefix}/portal/payout`);

    const form = page.locator("form", { has: page.locator('input[name="accountAgain"]') });
    const save = form.locator('button[type="submit"]');
    await expect(save).toBeEnabled();
    await form.locator('input[name="method"][value="vodafone_cash"]').check();
    await form.locator('input[name="account"]').fill("01000000000");
    await form.locator('input[name="accountAgain"]').fill("01000000001");
    await form.locator('input[name="accountName"]').fill("Sample Agency");
    await form.locator('input[name="currentPassword"]').fill(agency.password);
    await save.click();
    await expect(form.locator('input[name="accountAgain"]')).toHaveAttribute(
      "aria-invalid",
      "true",
    );

    await form.locator('input[name="accountAgain"]').fill("01000000000");
    await form.locator('input[name="currentPassword"]').fill("not the password");
    await save.click();
    await expect(form.locator('input[name="currentPassword"]')).toHaveAttribute(
      "aria-invalid",
      "true",
    );

    await form.locator('input[name="currentPassword"]').fill(agency.password);
    await save.click();
    await expect(form.getByRole("status")).toBeVisible();
    await expect(form.locator('input[name="account"]')).toHaveValue("");
    await page.goto(`${prefix}/portal/trips`);
    await expectPath(page, `${prefix}/portal/trips`);
  });
}
