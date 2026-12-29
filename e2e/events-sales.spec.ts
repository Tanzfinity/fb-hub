import { expect } from "@playwright/test";
import { test } from "./support/test";
import { newBusiness, owner, watchErrors } from "./support/business";

/**
 * Events sales: a booking, a proposal, and the organiser accepting it on a phone. Every path in detail:
 * scripts/local-app/contract-check.mjs; the rules: supabase/tests/ev_*. Function sheets: events-sheets.spec.ts.
 */
test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

test("Events: a proposal is sent and the organiser accepts it on a phone", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const base = await newBusiness(page, "E2E Events", ["Events and Banqueting"]);
  let link = "";

  await test.step("book a wedding", async () => {
    await page.goto(`${base}/events/new`);
    await page.locator("#ev-title").fill("E2E Hill wedding");
    const day = new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10);
    await page.locator("#ev-start").fill(`${day}T12:00`);
    await page.locator("#ev-end").fill(`${day}T23:00`);
    await page.locator("#ev-guests").fill("80");
    await page.locator("#ev-contact").fill("Sam Hill");
    await page.locator("#ev-email").fill("sam.hill@example.com");
    await page.getByRole("button", { name: "Add booking" }).click();
    await page.waitForURL(/\/events\/[0-9a-f-]{36}/);
  });

  const booking = new URL(page.url()).pathname;
  await test.step("say who the documents are from", async () => {
    await page.goto(`${base}/events/settings/contracts`);
    await page.getByLabel("Name on the documents").fill("E2E Events Ltd");
    await page.getByLabel("Address", { exact: true }).fill("1 Example Street, London");
    await page.getByLabel("Phone", { exact: true }).fill("020 7946 0117");
    await page.getByRole("button", { name: "Save business details" }).click();
    await expect(page.getByText("Business details saved.").first()).toBeVisible();
  });

  await test.step("write a proposal and make its private link", async () => {
    await page.goto(`${booking}/documents/proposal`);
    await expect(page.getByLabel("Client’s full name")).toHaveValue("Sam Hill");
    await page.getByRole("button", { name: "Add an empty line" }).click();
    const line = page
      .locator("fieldset")
      .filter({ has: page.locator("legend", { hasText: /^Line 1$/ }) });
    await line.getByLabel("Name", { exact: true }).fill("Three-course menu");
    await line.getByLabel("Price each (£)").fill("45");
    await page.getByRole("button", { name: "Save and check" }).click();
    await page.waitForURL(/documents\/proposal\/check$/);
    await page.getByRole("button", { name: "Make the link" }).click();
    link = await page.getByRole("textbox", { name: "Private link" }).inputValue();
  });

  await test.step("the organiser accepts, without signing in", async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const guest = await phone.newPage();
    await guest.goto(link);
    await guest.getByLabel("Your full name").fill("Sam Hill");
    await guest.getByLabel(/I have read this proposal/).check();
    await guest.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(guest.getByText("This proposal is accepted").first()).toBeVisible();
    await phone.close();
  });

  await test.step("the business sees that it was accepted", async () => {
    await page.getByRole("link", { name: "See this version" }).click();
    await expect(page.getByText("Accepted online by Sam Hill").first()).toBeVisible();
  });
  expect(errors).toEqual([]);
});
