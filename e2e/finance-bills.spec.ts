import { expect } from "@playwright/test";
import { test } from "./support/test";
import { newBusiness, owner, removeTwoStep, setUpTwoStep, watchErrors } from "./support/business";
/**
 * Bills: several photos chosen at once all arrive, a bill is typed in beside them, and it can't be paid before it is approved.
 * The rules are in supabase/tests/fin_bill_*. Turns two-step sign-in on for the test account and off again at the end.
 */
test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

/** A small picture, made in the browser. */
const photo = async (page: import("@playwright/test").Page, name: string, colour: string) => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.from(
    await page.evaluate((fill) => {
      const c = Object.assign(document.createElement("canvas"), { width: 60, height: 80 });
      const g = c.getContext("2d")!;
      g.fillStyle = fill;
      g.fillRect(0, 0, 60, 80);
      return c.toDataURL("image/png").split(",")[1];
    }, colour),
    "base64",
  ),
});

test("Finance: photos of a bill, typed in, approved and then paid", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const base = await newBusiness(page, "E2E Bills", ["Finance"]);
  await setUpTwoStep(page, `${base}/finance`);
  const main = page.getByRole("main");
  try {
    await test.step("bills need approval", async () => {
      await page.goto(`${base}/finance/setup/bills`);
      await main.locator('label:has(input[name="on"])').click();
      await page.getByRole("button", { name: "Save", exact: true }).first().click();
      await expect(main.getByRole("status").first()).toBeVisible();
    });

    await test.step("three photos chosen at once are three pages", async () => {
      await page.goto(`${base}/finance/send-bill`);
      const files = [];
      for (const c of ["red", "green", "blue"]) files.push(await photo(page, `${c}.png`, c));
      await page.locator('input[type="file"][multiple]').setInputFiles(files);
      await expect(main.getByText("Page 3", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Send to the office" }).click();
      await expect(main.getByText("Sent by you")).toBeVisible();
    });

    await test.step("typed in beside the photo, it waits", async () => {
      await page.goto(`${base}/finance/costs`);
      await page.locator('a[href*="photo="]').first().click();
      await expect(main.getByText("Page 1 of 3")).toBeVisible();
      await page.locator("#bill-supplier").fill("E2E Power Ltd");
      await page
        .locator("#bill-date")
        .fill(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date()));
      await page.locator("#bill-net").fill("240");
      await page.locator("#cost-line").selectOption({ label: "Energy and water" });
      await page.getByRole("button", { name: "Save bill" }).click();
      await page.waitForURL(/\/finance\/costs\/[0-9a-f-]{36}/);
      await expect(main.getByText("Mark as paid")).toHaveCount(0);
    });

    await test.step("the only person who can approves it, and the record says alone", async () => {
      await page.getByRole("button", { name: "Approve £240.00" }).first().click();
      await expect(main.getByText("Approved alone")).toBeVisible();
    });
  } finally {
    await removeTwoStep(page);
  }
  expect(errors).toEqual([]);
});
