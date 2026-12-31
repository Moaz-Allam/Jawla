import { expect, type Page, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, signIn } from "./support/staff";
import { overflowX } from "./support/trips";

// Spec 0038 (the trip helper) at 390px with the fake AI: an agency pastes its trip, checks what was
// read, confirms each price by itself, answers and skips questions, pastes a second text that
// disagrees, and ends at the photos. The nine steps show the same draft. Then the Arabic chat, with a
// text the AI cannot read.

const PHONE = { width: 390, height: 844 };

const TEXT = `Blue Hole day trip. We leave Dahab at 8:00 AM, back by 5:00 PM. Up to 12 travelers.
We spend two hours at the Blue Hole. Snorkeling is included. Camel ride is optional, 300 EGP.
The trip is 1,500 EGP per person. المرشد يتحدث العربية والإنجليزية
Book on 01012345678 or trips@example.com`;

const title = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 3, name });
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const fits = async (page: Page) => expect(await overflowX(page)).toBeLessThanOrEqual(0);

test("an agency pastes its trip, confirms what was read, and is asked for the rest (spec 0038)", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const agency = await freshAgencyLogin("helper");
  const page = await (await browser.newContext({ viewport: PHONE })).newPage();
  await signIn(page, agency.email, agency.password);
  await expectPath(page, "/portal");
  await page.goto("/portal/trips/new");
  await page.getByLabel("Where does the trip go?").selectOption({ label: "Dahab" });
  await press(page, "Start");
  await expectPath(page, /\/portal\/trips\/[0-9a-f-]{36}\/edit$/);

  await press(page, "Open the trip helper");
  await expect(
    page.getByRole("heading", { level: 2, name: "Paste your trip and we fill it in" }),
  ).toBeFocused();
  await fits(page);
  await page.getByRole("textbox", { name: "Your trip text" }).fill(TEXT);
  await press(page, "Read my text");

  // What was read, with the words it came from. The prices are not in this list, and what the AI
  // made up (a diving activity, a German guide) is nowhere.
  await expect(title(page, "Check 7 answers")).toBeFocused();
  await expect(page.getByText("From your text: “⁨Up to 12 travelers⁩”")).toBeVisible();
  await expect(page.getByText(/Diving|German/)).toHaveCount(0);
  await expect(page.getByText("1,500 EGP", { exact: true })).toHaveCount(0);
  await fits(page);

  // One is put right with the form's own control, one is left out, the rest are right.
  await page.getByRole("button", { name: /^Change: What time are you back/ }).click();
  // Nothing else can be saved under an open change.
  await expect(page.getByRole("button", { name: /^Right: / })).toHaveCount(0);
  await page.getByLabel("What time are you back?").fill("16:30");
  await press(page, "Save this answer");
  await page.getByRole("button", { name: /^Leave out: Which languages/ }).click();
  await press(page, "All of these are right");

  // Each price by itself.
  await expect(title(page, "Check this price")).toBeFocused();
  await expect(page.getByText("1,500 EGP", { exact: true })).toBeVisible();
  await press(page, "Leave out");
  await expect(page.getByText("Camel ride at Blue Hole: price per person")).toBeVisible();
  await press(page, "Yes, everyone pays this");

  // Then the questions, in the form's order, with its own controls.
  await expect(title(page, /^Next question/)).toBeFocused();
  await expect(
    page.getByRole("textbox", { name: /^How many travelers does the trip need/ }),
  ).toBeVisible();
  await press(page, "Next");
  await expect(page.getByText("Finish this answer first, or skip it for now.")).toBeVisible();
  await press(page, "Skip for now");
  const languages = page.getByRole("group", { name: /^Which languages does the guide speak/ });
  await languages.getByText("English", { exact: true }).click();
  await press(page, "Next");
  await fits(page);

  // A second text that disagrees: both answers are shown, and the agency's own stays.
  await press(page, "Paste more text");
  await page
    .getByRole("textbox", { name: "Your trip text" })
    .fill("Correction. Up to 10 travelers this season.");
  await press(page, "Read my text");
  await expect(title(page, "Your text says something else")).toBeFocused();
  await expect(page.getByText("With your text")).toBeVisible();
  await press(page, "Keep my answer");

  // Everything else skipped: the end says what is open, offers it again, and never sends the trip.
  const end = title(page, /questions are still open$/);
  const price = page.getByRole("textbox", { name: /^What does one adult pay/ });
  let priced = false;
  for (let asked = 0; asked < 40 && !(await end.isVisible()); asked++) {
    if (await price.isVisible()) {
      // The question stays until Next: "1" is a price too, but not the one being typed.
      await price.pressSequentially("1500");
      await expect(price).toHaveValue("1500");
      await press(page, "Next");
      priced = true;
      continue;
    }
    // The packing list comes filled in from the plan, so it has nothing to skip.
    const skip = page.getByRole("button", { name: "Skip for now", exact: true });
    await ((await skip.isVisible()) ? skip.click() : press(page, "Next"));
  }
  await expect(end).toBeFocused();
  expect(priced).toBe(true);
  await expect(page.getByText("1,500 EGP", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask me these again" })).toBeVisible();
  await fits(page);
  await press(page, "Go to the photos");
  await expect(page.getByRole("heading", { level: 2, name: "Photos" })).toBeVisible();

  // The steps hold the same draft, also after a reload.
  await expect(page.getByRole("status").filter({ hasText: /^Saved\. / })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^The trip/ }).click();
  await expect(page.getByLabel("What time do you leave?")).toHaveValue("08:00");
  await expect(page.getByLabel("What time are you back?")).toHaveValue("16:30");
  await page.getByRole("button", { name: /^The group/ }).click();
  await expect(page.getByRole("textbox", { name: /^What is the largest group/ })).toHaveValue("12");

  // Arabic, right to left. The AI fails: the text stays, and the questions go on.
  await page.goto(`/ar${new URL(page.url()).pathname}`);
  await press(page, "افتح مساعد الرحلة");
  const box = page.getByRole("textbox", { name: "نص رحلتك" });
  await box.fill("رحلة إلى دهب، the helper fails على هذا النص");
  await press(page, "اقرأ النص");
  await expect(page.getByText(/لم نتمكن من قراءة النص هذه المرة/)).toBeVisible();
  await expect(box).toHaveValue(/the helper fails/);
  await fits(page);
  await press(page, "تابع بدونه");
  await expect(title(page, /^السؤال التالي/)).toBeFocused();
  await fits(page);
});
