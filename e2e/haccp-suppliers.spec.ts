import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * HACCP plan builder and supplier approval. The owner creates a restaurant workspace, starts a
 * HACCP plan from the catering template, publishes it and opens a new draft; then suspends a
 * supplier, records a delivery from it (a warning and a reason are needed, and the delivery is
 * still recorded) and sees it in red in the HACCP and suppliers report. Permissions, immutable
 * versions, document storage and the Action Centre items are covered by
 * supabase/tests/haccp_suppliers_test.sql.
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

test("HACCP plan and supplier approval", async ({ page }) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  const base = `/app/${slug}/food-safety`;

  await test.step("create a restaurant workspace", async () => {
    await signIn(page, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E HACCP");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
  });

  await test.step("start a plan from the template, publish it, then open a new draft", async () => {
    await page.goto(`${base}/haccp`);
    await page.getByRole("main").locator("summary").filter({ hasText: "Main site" }).click();
    await page.getByLabel("Nation").selectOption("england");
    await page.getByRole("button", { name: "Start a plan" }).click();
    await page.waitForURL(`**${base}/haccp/*/edit`);
    await expect(page.getByRole("heading", { name: "Process steps" })).toBeVisible();
    await shot(page, "haccp-builder");

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/You are publishing as/)).toBeVisible();
    await dialog.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Plan published.").last()).toBeVisible();

    await page.goto(`${base}/haccp`);
    await page.getByRole("link", { name: "Open plan" }).click();
    await expect(page.getByText(/Version 1, published/).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Critical control points" })).toBeVisible();
    await shot(page, "haccp-plan");

    await page.getByRole("button", { name: "Edit (new draft)" }).click();
    await page.waitForURL(`**${base}/haccp/*/edit`);
    await expect(page.getByText("Draft of version 2")).toBeVisible();
  });

  await test.step("suspend a supplier", async () => {
    await page.goto(`${base}/suppliers?new=1`);
    await page.getByLabel("Name", { exact: true }).fill("E2E Seafood Ltd");
    await page.getByRole("button", { name: "Add supplier" }).click();
    await expect(page.getByText("Supplier added.").last()).toBeVisible();
    await page.getByRole("link", { name: "E2E Seafood Ltd" }).click();
    await page.locator("summary").filter({ hasText: "Approval checks" }).click();
    await page
      .getByRole("group", { name: "Decision" })
      .getByText("Suspended", { exact: true })
      .click();
    await page.getByLabel("Reason", { exact: true }).fill("Chilled delivery arrived at 11°C.");
    await page.getByRole("button", { name: "Record decision" }).click();
    await expect(page.getByText("Approval decision recorded.").last()).toBeVisible();
  });

  await test.step("a delivery from it needs a reason and is still recorded", async () => {
    await page.goto(`${base}/deliveries?new=1`);
    await page
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: "E2E Seafood Ltd (suspended)" });
    await expect(page.getByText(/E2E Seafood Ltd is .* on your supplier list/)).toBeVisible();
    await page.getByLabel("What was delivered").fill("Frozen prawns");
    await page.getByLabel("Frozen food temperature (°C)").fill("-19");
    await page.getByLabel("Why are you taking this delivery?").fill("Usual supplier out of stock.");
    await shot(page, "delivery-unapproved");
    await page.getByRole("button", { name: "Record delivery" }).click();
    await expect(page.getByText("Delivery recorded.").last()).toBeVisible();
  });

  await test.step("the report shows it in red", async () => {
    await page.goto(`/app/${slug}/reports/haccp-suppliers?period=thisWeek`);
    await expect(
      page.getByRole("heading", { name: "Deliveries from suppliers not approved" }),
    ).toBeVisible();
    const cell = page.getByRole("cell", { name: "Usual supplier out of stock." });
    await expect(cell).toBeVisible();
    await expect(cell).toHaveClass(/danger-text/);
    await shot(page, "haccp-report");
  });

  expect(consoleErrors).toEqual([]);
});
