import { expect } from "@playwright/test";
import { test } from "./support/test";
import { newBusiness, owner, watchErrors } from "./support/business";

/** Stock: add an item, book a delivery in, count it. The database rules are in supabase/tests/stock_test.sql. */
test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

test("Stock: an item, a delivery and a count sent with one press", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const base = await newBusiness(page, "E2E Stock", ["Stock and Inventory"]);
  const main = page.getByRole("main");

  await test.step("add an item", async () => {
    await page.goto(`${base}/stock/items/new`);
    await page.getByLabel("Item name").fill("House red");
    await page.getByLabel("Counted in").selectOption({ label: "bottles" });
    await page.getByLabel("Cost", { exact: true }).fill("6.50");
    await page.getByRole("button", { name: "Add item" }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/items/new"));
    await expect(main.getByText("House red").first()).toBeVisible();
  });

  await test.step("book a delivery in", async () => {
    await page.goto(`${base}/stock/deliveries?new=delivery`);
    await page.getByLabel("Item 1", { exact: true }).selectOption({ label: "House red" });
    await page.getByLabel(/^Quantity/).fill("12");
    await page.getByRole("button", { name: "Book delivery in" }).click();
    await expect(page.getByText("Delivery booked in (1 item).")).toBeVisible();
    await expect(main.getByText(/House red 12/).first()).toBeVisible();
  });

  await test.step("count it: Submit straight after typing is enough", async () => {
    await page.goto(`${base}/stock/stocktakes`);
    await page.getByRole("link", { name: "Start a stocktake" }).click();
    await main.getByRole("button", { name: /^Start/ }).click();
    await page.waitForURL(/\/stocktakes\/[0-9a-f-]{36}/);
    await main.getByRole("textbox", { name: /House red/ }).fill("11");
    await page.getByRole("button", { name: /^Submit/ }).click();
    await page.waitForURL(/submitted/);
    await page.goto(`${base}/stock`);
    await expect(
      main
        .getByRole("row", { name: /House red/ })
        .or(main.getByRole("listitem").filter({ hasText: "House red" }))
        .first(),
    ).toContainText("11");
  });
  expect(errors).toEqual([]);
});
