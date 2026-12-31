import { expect, type Page, test } from "@playwright/test";
import { expectPath, freshAgencyLogin, signIn } from "./support/staff";
import { overflowX } from "./support/trips";

// Spec 0038 (the trip helper) at 390px with the fake AI: an agency pastes its trip into the chat, the
// answers go into the form at once, and the chat asks for the rest: with buttons, boxes, and typed
// answers. A second text that disagrees is asked about. The end leads to the photos and the preview, and
// the nine steps show the same draft. Then the Arabic chat, with a text the AI cannot read.

const PHONE = { width: 390, height: 844 };

const TEXT = `Blue Hole day trip. We leave Dahab at 8:00 AM, back by 5:00 PM. Up to 12 travelers.
We spend two hours at the Blue Hole. Snorkeling is included. Camel ride is optional, 300 EGP.
The trip is 1,500 EGP per person. المرشد يتحدث العربية والإنجليزية
Book on 01012345678 or trips@example.com`;

const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).click();
/**
 * The bot's turn: its question, with the buttons and boxes that answer it. The form's own control in it
 * may be a group (a fieldset) of the same name.
 */
const turn = (page: Page, name: string | RegExp) =>
  page.getByRole("group", { name, exact: typeof name === "string" }).and(page.locator("div"));
const fits = async (page: Page) => expect(await overflowX(page)).toBeLessThanOrEqual(0);

test("an agency pastes its trip, the form fills in, and the chat asks for the rest (spec 0038)", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const agency = await freshAgencyLogin("helper");
  const page = await (await browser.newContext({ viewport: PHONE })).newPage();
  await signIn(page, agency.email, agency.password);
  await expectPath(page, "/portal");
  await page.goto("/portal/trips/new");
  await page.getByLabel("Where does the trip go?").selectOption({ label: "Dahab" });
  await press(page, "Start");
  await expectPath(page, /\/portal\/trips\/[0-9a-f-]{36}\/edit$/);

  await press(page, "Open the trip helper");
  await expect(page.getByRole("heading", { level: 2, name: "Trip helper" })).toBeFocused();
  await fits(page);
  const box = page.getByRole("textbox", { name: "Your message" });
  await box.fill(TEXT);
  await press(page, "Send");

  // In the form at once, with nothing to approve. What the AI made up (a diving activity, a German
  // guide) is nowhere.
  const chat = page.getByRole("log", { name: "The chat so far" });
  await expect(chat.getByText("Done. I put 8 answers in your form:")).toBeVisible();
  await expect(chat.getByText("1,500 EGP", { exact: true })).toBeVisible();
  await expect(chat.getByText(/Snorkeling \(In the price\) · Camel ride/)).toBeVisible();
  await expect(page.getByText(/Diving|German/)).toHaveCount(0);
  await fits(page);

  // The first question is typed into the chat like any message.
  await expect(turn(page, /^How many travelers does the trip need/)).toBeVisible();
  await box.fill("whatever");
  await press(page, "Send");
  await expect(chat.getByText(/^I did not get that/)).toBeVisible();
  await box.fill("4");
  await press(page, "Send");
  await expect(box).toBeFocused();
  await expect(chat.getByText("4 travelers", { exact: true })).toBeVisible();

  // The next one has the form's own box, and it waits for an answer.
  const age = turn(page, /^What is the youngest age/);
  await age.getByRole("button", { name: "Done", exact: true }).click();
  await expect(age.getByText("Finish this answer first, or skip it for now.")).toBeVisible();
  await age.getByRole("textbox").fill("6");
  await age.getByRole("button", { name: "Done", exact: true }).click();
  // A choice is one tap, and the next question takes the focus.
  await turn(page, /^How hard is the trip/)
    .getByRole("button", { name: /^Easy/ })
    .click();
  await expect(turn(page, /^Who is it good for/)).toBeFocused();
  await fits(page);

  // A second text that disagrees: both answers are shown, and the agency's own stays.
  await box.fill("Correction. Up to 10 travelers this season.");
  await press(page, "Send");
  await expect(turn(page, /^Your text says something else/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Use the new one.*10 travelers/ })).toBeVisible();
  await press(page, /^Keep my answer.*12 travelers/);

  // The rest is skipped, except what the plan lacks: who pays the camel ride.
  const end = turn(page, /questions are still open:$/);
  const pays = turn(page, /Camel ride.*do Egyptians pay the same/);
  let paid = false;
  await expect(turn(page, /^Who is it good for/)).toBeVisible();
  for (let asked = 0; asked < 40 && !(await end.isVisible()); asked++) {
    const open = turn(page, /\S/).filter({
      has: page.getByRole("button", { name: /^(Skip for now|Done)$/ }),
    });
    await expect(open.or(end).first()).toBeVisible();
    if (await end.isVisible()) break;
    if (await pays.isVisible()) {
      await pays.getByRole("button", { name: /^Yes, one price/ }).click();
      await expect(pays).toBeHidden();
      paid = true;
      continue;
    }
    const name = await open.first().getAttribute("aria-label");
    // The packing list comes filled in from the plan, so it has nothing to skip.
    const skip = page.getByRole("button", { name: "Skip for now", exact: true });
    await ((await skip.isVisible()) ? skip.click() : press(page, "Done"));
    await expect(turn(page, name!)).toBeHidden();
  }
  await expect(end).toBeFocused();
  expect(paid).toBe(true);
  await expect(page.getByRole("button", { name: "Ask me these again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview the trip" })).toBeVisible();
  await fits(page);
  await press(page, "Go to the photos");
  await expect(page.getByRole("heading", { level: 2, name: "Photos" })).toBeVisible();

  // The steps hold the same draft, also after a reload.
  await expect(page.getByRole("status").filter({ hasText: /^Saved\. / })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^The trip/ }).click();
  await expect(page.getByLabel("What time do you leave?")).toHaveValue("08:00");
  await expect(page.getByLabel("What time are you back?")).toHaveValue("17:00");
  await page.getByRole("button", { name: /^The group/ }).click();
  await expect(page.getByRole("textbox", { name: /^What is the largest group/ })).toHaveValue("12");
  await expect(page.getByRole("textbox", { name: /^How many travelers/ })).toHaveValue("4");
  await page.getByRole("button", { name: /^Price/ }).click();
  await expect(page.getByRole("textbox", { name: /^What does one adult pay/ })).toHaveValue("1500");

  // Arabic, right to left. The AI fails: the text stays, and the questions go on.
  await page.goto(`/ar${new URL(page.url()).pathname}`);
  await press(page, "افتح مساعد الرحلة");
  const message = page.getByRole("textbox", { name: "رسالتك" });
  await message.fill("رحلة إلى دهب، the helper fails على هذا النص");
  await press(page, "إرسال");
  await expect(page.getByText(/لم نتمكن من قراءة النص هذه المرة/)).toBeVisible();
  await expect(message).toHaveValue(/the helper fails/);
  await fits(page);
  await expect(turn(page, /^ما أصغر سن|^لمن تناسب|^من لا تناسبهم/).first()).toBeVisible();
  await fits(page);
});
