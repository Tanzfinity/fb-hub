import { expect } from "@playwright/test";
import { test } from "./support/test";
import { newBusiness, owner, removeTwoStep, setUpTwoStep, watchErrors } from "./support/business";
/**
 * Finance: add a bill, and be refused the same bill twice. The rules are in supabase/tests/fin_*.
 * Turns two-step sign-in on for the test account and off again at the end.
 */
test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

test("Finance: a bill is added once and shows for its month", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const base = await newBusiness(page, "E2E Finance", ["Finance"]);
  await setUpTwoStep(page, `${base}/finance`);
  try {
    const main = page.getByRole("main");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(
      new Date(),
    );
    let shown = 0; // a row may name the supplier more than once
    const fill = async () => {
      await page.goto(`${base}/finance/costs?new=1`);
      await page.locator("#bill-supplier").fill("E2E Fish Ltd");
      await page.locator("#bill-reference").fill("INV-1001");
      await page.locator("#bill-date").fill(today);
      await page.locator("#bill-net").fill("240");
      await page.locator("#cost-place").selectOption({ label: "Main site" });
      await page.locator("#cost-line").selectOption({ label: "Food bought" });
      await page.locator("#cost-area").selectOption({ index: 1 });
      await page.getByRole("button", { name: "Save bill" }).click();
    };

    await test.step("add a bill", async () => {
      await fill();
      await page.waitForURL((url) => !url.searchParams.has("new"));
      await expect(main.getByText("E2E Fish Ltd").first()).toBeVisible();
      await expect(main.getByText(/£240/).first()).toBeVisible();
      await page.goto(`${base}/finance/costs`);
      await expect(main.getByText("E2E Fish Ltd").first()).toBeVisible();
      shown = await main.getByText("E2E Fish Ltd").count();
    });

    await test.step("the same invoice again is refused", async () => {
      await fill();
      await expect(main.getByRole("alert").first()).toBeVisible();
      await page.goto(`${base}/finance/costs`);
      await expect(main.getByText("E2E Fish Ltd")).toHaveCount(shown);
    });
  } finally {
    await removeTwoStep(page);
  }
  expect(errors).toEqual([]);
});
