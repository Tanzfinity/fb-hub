import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { test } from "./support/test";
import { newBusiness, owner, removeTwoStep, setUpTwoStep, watchErrors } from "./support/business";
/**
 * Cash flow downloads (29/12/2026): with one company the address has nothing to add to, and Excel, CSV and
 * PDF all led to "Page not found". Turns two-step sign-in on for the test account and off again at the end.
 */
test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

test("Finance: the cash flow downloads as Excel, CSV and PDF", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const base = await newBusiness(page, "E2E Cash", ["Finance"]);
  await setUpTwoStep(page, `${base}/finance`);
  try {
    await test.step("say how the accounts are kept, and what is in the bank", async () => {
      await page.goto(`${base}/finance/setup`);
      await page.getByText("Nothing yet", { exact: true }).click();
      await page.getByRole("button", { name: "Save and continue" }).click();
      await page.waitForURL(/step=/);
      await page.goto(`${base}/finance/cash-flow/setup`);
      await page.getByLabel("Account name").fill("Main account");
      await page.getByRole("button", { name: "Add this account" }).click();
      await page.getByLabel("Main account, balance").fill("12500");
      await page.getByText("Yes, all of them", { exact: true }).click();
      await page.getByRole("button", { name: "Save the balance" }).click();
      await expect(page.getByText(/£12,500 on/).first()).toBeVisible();
    });

    await test.step("download each kind and read the start of the file", async () => {
      await page.goto(`${base}/finance/cash-flow`);
      for (const [name, starts] of [
        ["Excel", "PK"],
        ["CSV", "\ufeffProperty"],
        ["PDF", "%PDF"],
      ] as const) {
        const link = page.getByRole("link", { name: new RegExp(name) });
        if (!(await link.isVisible()))
          await page.locator("summary", { hasText: "Download" }).click();
        const [file] = await Promise.all([page.waitForEvent("download"), link.click()]);
        expect(await file.failure()).toBeNull();
        expect(file.suggestedFilename()).toMatch(/^cash-flow-\d{4}-\d\d-\d\d\.(xlsx|csv|pdf)$/);
        expect(readFileSync(await file.path(), "utf8").startsWith(starts)).toBe(true);
      }
    });
  } finally {
    await removeTwoStep(page);
  }
  expect(errors).toEqual([]);
});
