import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Housekeeping v0 finish (15/12/2026). The owner creates a hotel workspace, adds a room type and
 * two rooms, reports a fault from a room (it becomes a Maintenance repair job and takes the room
 * out of order), then logs a lost item, marks it claimed and disposes of another with a reason.
 * Permissions, owner-detail privacy, the purge and the Action Centre items are covered by
 * supabase/tests/housekeeping_ops_test.sql.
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

test("housekeeping faults and lost property", async ({ page }) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const base = `/app/${slug}/housekeeping`;

  await test.step("create a hotel workspace with two rooms", async () => {
    await signIn(page, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Housekeeping");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Hotel", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);

    await page.goto(`${base}/setup?tab=types&new=1`);
    await page.getByLabel("Name", { exact: true }).first().fill("Double");
    await page.getByRole("button", { name: "Add room type" }).click();
    await expect(
      page.getByRole("main").getByText("Double").filter({ visible: true }).first(),
    ).toBeVisible();
    await page.goto(`${base}/setup?tab=rooms&new=1`);
    await page.getByLabel("Room numbers or names").fill("101-102");
    await page.getByRole("button", { name: "Add rooms" }).click();
    await expect(page.getByText("2 rooms added.").last()).toBeVisible();
  });

  await test.step("report a fault and take the room out of order", async () => {
    await page.goto(base);
    await page.locator(`a[href*="${base}/rooms/"]`).first().click();
    await page.waitForURL(`**${base}/rooms/*`);
    await page.locator("summary").filter({ hasText: "Report a fault" }).click();
    await page.getByLabel(/What's wrong\?/).fill("Shower leaking");
    await page.getByLabel("Priority").filter({ visible: true }).selectOption("high");
    await page.getByLabel("Take the room out of order until it's fixed").check();
    await page.getByRole("button", { name: "Send to Maintenance" }).click();
    await expect(page.getByText("Sent to Maintenance.").last()).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: "Open the repair job" })).toBeVisible();
    await shot(page, "hk-room-fault");
    await page.getByRole("link", { name: "Open the repair job" }).click();
    await expect(page.getByText(/Shower leaking/).first()).toBeVisible();
  });

  await test.step("log a lost item and mark it claimed", async () => {
    await page.goto(`${base}/lost/new`);
    await page.getByLabel(/What was found\?/).fill("Black umbrella with wooden handle");
    await page.getByLabel("Category").selectOption("other");
    await page.getByLabel(/Kept in/).fill("Housekeeping office, shelf 2");
    await page.getByRole("button", { name: "Log item" }).click();
    await page.waitForURL(`**${base}/lost/*`);
    await expect(page.getByText("Black umbrella with wooden handle").first()).toBeVisible();
    await page
      .locator("summary")
      .filter({ hasText: /^Outcome/ })
      .click();
    await page.getByRole("button", { name: "Claimed", exact: true }).click();
    await expect(page.getByRole("definition").filter({ hasText: /^Claimed$/ })).toBeVisible();
    await shot(page, "hk-lost-item");
  });

  await test.step("dispose of an item with a reason", async () => {
    await page.goto(`${base}/lost/new`);
    await page.getByLabel(/What was found\?/).fill("Odd sock");
    await page.getByRole("button", { name: "Log item" }).click();
    await page.waitForURL(`**${base}/lost/*`);
    await page
      .locator("summary")
      .filter({ hasText: /^Dispose of this item/ })
      .click();
    await page.getByLabel("Reason").fill("Not worth keeping");
    await page.getByRole("button", { name: "Dispose of…" }).click();
    await expect(page.getByText("Disposed of").first()).toBeVisible();

    await page.goto(`${base}/lost?status=all`);
    await expect(page.getByText("Odd sock")).toBeVisible();
    await expect(page.getByText("Black umbrella with wooden handle")).toBeVisible();
    await shot(page, "hk-lost-list");
  });
});
