import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Phase 5b: food safety records. The owner creates a restaurant workspace (Food
 * safety is recommended, so it is on), adds a fridge with the suggested limit,
 * logs an in-range and an out-of-range reading (which opens a corrective action),
 * records a rejected delivery, sets up and signs off a cleaning task, reports a
 * food safety issue with its category, and prints the records for an inspection.
 * Who may do what is covered by supabase/tests/food_safety_test.sql.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const shots = process.env.E2E_SCREENSHOT_DIR;

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

async function signIn(page: Page, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

test("Phase 5b: temperatures, deliveries, cleaning, issues and inspection records", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  const base = `/app/${slug}/food-safety`;

  await test.step("create a restaurant workspace with Food safety on", async () => {
    await signIn(page, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Food Safety");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);
    // Food safety is in the Safety & Compliance menu in the header (24/12/2026).
    await page
      .locator("[data-top-header]")
      .getByRole("button", { name: "Safety & Compliance", exact: true })
      .click();
    await expect(
      page.locator("#header-menu-safety").locator('a[href$="/food-safety"]'),
    ).toBeVisible();
  });

  await test.step("add a fridge with the suggested limit", async () => {
    await page.goto(`${base}/equipment?new=1`);
    await page.getByLabel("Name").last().fill("Walk-in fridge");
    await expect(page.getByLabel(/^Highest allowed/)).toHaveValue("5");
    await page.getByRole("button", { name: "Add equipment" }).click();
    await expect(page.getByText("Equipment added.").last()).toBeVisible();
    await page.goto(`${base}/equipment`);
    await page.getByRole("main").locator("summary").filter({ hasText: "Walk-in fridge" }).click();
    await expect(page.getByRole("button", { name: "Save Walk-in fridge" })).toBeVisible();
  });

  await test.step("log temperatures; out of range asks what was done", async () => {
    await page.goto(base);
    const reading = page.getByLabel("Reading for Walk-in fridge (°C)");
    await reading.fill("3.5");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Temperature recorded.").last()).toBeVisible();
    await expect(reading).toHaveValue("");
    // Wait for the refreshed page (and React's form reset) before the next reading.
    await expect(page.getByText(/^Last today: 3\.5°C/)).toBeVisible();

    await reading.fill("9");
    await expect(page.getByText("This is outside the limits.")).toBeVisible();
    await page.getByLabel("What did you do?").fill("Moved stock to the reach-in fridge");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText(/corrective action has been opened/).last()).toBeVisible();
    await page.goto(`${base}?tab=recent`);
    await expect(page.getByText("Moved stock to the reach-in fridge")).toBeVisible();
    await shot(page, "5b-temperatures");

    await page.goto(`/app/${slug}/actions`);
    await expect(page.getByText(/Walk-in fridge: 9(\.0)?°C/).first()).toBeVisible();
  });

  await test.step("record a rejected delivery", async () => {
    await page.goto(`${base}/deliveries?new=1`);
    await page.getByLabel("Supplier").fill("Fresh Foods Ltd");
    // A supplier not on the list yet needs a reason before the delivery is taken.
    await page
      .getByLabel("Why are you taking this delivery?")
      .fill("Usual supplier, not set up yet");
    await page.getByLabel(/^Chilled food temperature/).fill("11");
    const issue = page.getByLabel(/^What was wrong/);
    await expect(issue).not.toHaveAttribute("required");
    await page.getByText("Rejected", { exact: true }).click();
    // Rejecting makes "What was wrong?" required before the form can be sent.
    await expect(issue).toHaveAttribute("required");
    await issue.fill("Chilled goods arrived at 11°C");
    await page.getByRole("button", { name: "Record delivery" }).click();
    await expect(
      page.getByText("Delivery recorded and a corrective action opened.").last(),
    ).toBeVisible();
    await expect(page.getByText("Chilled goods arrived at 11°C")).toBeVisible();
    await shot(page, "5b-deliveries");
  });

  await test.step("set up and sign off cleaning", async () => {
    await page.goto(`${base}/cleaning?tab=schedule&new=1`);
    await page.getByLabel("Task").fill("Clean and sanitise the slicer");
    await page.getByLabel(/^Area or equipment/).fill("Prep kitchen");
    await page.getByLabel(/^Chemicals/).fill("Sanitiser D10, 1:40");
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByText("Cleaning task added.").last()).toBeVisible();
    await page.goto(`${base}/cleaning`);
    await page.getByRole("button", { name: "Sign off Clean and sanitise the slicer" }).click();
    await expect(page.getByText("Cleaning signed off.").last()).toBeVisible();
    await expect(page.getByText("Nothing left to sign off.")).toBeVisible();
    await shot(page, "5b-cleaning");
  });

  await test.step("report a food safety issue with its category", async () => {
    await page.goto(`/app/${slug}/issues/new?kind=food_safety`);
    await expect(page.getByText("What kind of food safety issue?")).toBeVisible();
    await page.getByText("Pest sighting", { exact: true }).click();
    await page.getByLabel("What's wrong?").fill("Mouse droppings in dry store");
    await page.getByRole("button", { name: "Send report" }).click();
    await page.waitForURL(`**/issues/*`);
    await expect(page.getByText("Food safety · Pest sighting")).toBeVisible();
  });

  await test.step("records for an inspection", async () => {
    await page.goto(`${base}/records`);
    await expect(page.getByRole("heading", { name: "Inspection records" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
    // One record at a time on screen; a print holds them all.
    const records = page.getByRole("navigation", { name: "Records", exact: true });
    for (const h of [
      "Temperatures",
      "Cleaning",
      "Deliveries",
      "Food safety issues",
      "Corrective actions",
    ]) {
      await records.getByRole("link", { name: h, exact: true }).click();
      await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
      if (h === "Corrective actions")
        await expect(page.getByText("Moved stock to the reach-in fridge").first()).toBeAttached();
      if (h === "Food safety issues")
        await expect(page.getByText("Mouse droppings in dry store")).toBeVisible();
    }
    await expect(page.getByText("It is not a certificate")).toBeVisible();
    await shot(page, "5b-records");
  });

  expect(consoleErrors).toEqual([]);
});
