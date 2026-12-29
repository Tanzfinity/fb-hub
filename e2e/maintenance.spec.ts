import { expect } from "@playwright/test";
import { test } from "./support/test";
import { newBusiness, owner, watchErrors } from "./support/business";

/** Maintenance: report a fault and mark it fixed with a cost. The rules are in supabase/tests/maintenance_test.sql. */
test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

test("Maintenance: a fault is reported, then fixed with its cost", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const base = await newBusiness(page, "E2E Maintenance", ["Equipment and Maintenance"]);

  await test.step("report a fault", async () => {
    await page.goto(`${base}/maintenance/new`);
    await page.getByLabel("What's wrong?").fill("Walk-in fridge is not cold");
    await page.getByText("High", { exact: true }).click();
    await page.getByRole("button", { name: "Report fault" }).click();
    await page.waitForURL(/\/maintenance\/[0-9a-f-]{36}/);
    await expect(page.getByRole("heading", { name: "Walk-in fridge is not cold" })).toBeVisible();
  });

  await test.step("mark it fixed", async () => {
    await page.locator("#job-status").selectOption({ label: "Fixed" });
    await page.locator("#job-text").fill("New fan fitted");
    await page.getByLabel(/^Cost/).fill("85");
    await page.getByRole("button", { name: "Update job" }).click();
    const main = page.getByRole("main");
    await expect(main.getByText("£85.00").first()).toBeVisible();
    await expect(main.getByText("New fan fitted").first()).toBeVisible();
  });
  expect(errors).toEqual([]);
});
