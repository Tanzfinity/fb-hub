import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Module plans (05/12/2026): the platform admin grants modules by contract, the owner switches
 * granted modules on, modules not granted show "Not in your plan", and a department limited to
 * some modules hides the others from the people who work in it.
 * The owner test account must be a platform admin while this runs (E2E_PLATFORM_ADMIN=1).
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const staff = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
};

test.skip(
  !owner.email || !staff.email || !process.env.E2E_PLATFORM_ADMIN,
  "Set E2E_* and E2E_PLATFORM_ADMIN=1 (owner temporarily a platform admin) to run.",
);

async function signIn(page: Page, who: { email: string; password: string }, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("Module plans: grants, Not in your plan and department allocation", async ({ browser }) => {
  const slug = `e2e-mp-${Date.now().toString(36)}`;
  const page = await (await browser.newContext()).newPage();
  const phone = await (
    await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
  ).newPage();
  const moduleCard = (name: RegExp) => page.getByRole("listitem").filter({ hasText: name });

  await test.step("a new workspace has no modules until they are granted", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Plan Bistro");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    // With no plan, the setup checklist asks for one rather than a step that cannot be done.
    await expect(page.getByText("Agree your plan with Taventra Hub")).toBeVisible();
    await page.goto(`/app/${slug}/settings/modules`);
    await expect(page.getByText("No plan yet")).toBeVisible();
    await expect(moduleCard(/^Stock and Inventory/).getByText("Not in your plan")).toBeVisible();
  });

  await test.step("the platform admin grants Food Safety and Stock", async () => {
    await grantAllModules(page, slug, ["Food Safety", "Stock and Inventory"]);
    await expect(page.getByText("In plan").or(page.getByText("Extra")).first()).toBeVisible();
  });

  await test.step("the owner sees Stock on and Events not in the plan", async () => {
    await page.goto(`/app/${slug}/settings/modules`);
    await expect(
      moduleCard(/^Stock and Inventory/).getByRole("button", { name: "Switch off" }),
    ).toBeVisible();
    await expect(moduleCard(/^Events and Banqueting/).getByText("Not in your plan")).toBeVisible();
    await expect(moduleCard(/^Events and Banqueting/).getByRole("button")).toHaveCount(0);
    await page.goto(`/app/${slug}/stock`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  });

  await test.step("the owner adds a Kitchen and limits it to Food Safety", async () => {
    await page.goto(`/app/${slug}/settings/locations`);
    await page.getByLabel("Department name").fill("Kitchen");
    await page.getByLabel("Department type").selectOption({ label: "Kitchen" });
    await page.getByRole("button", { name: "Add department" }).click();
    await expect(page.getByText("Kitchen", { exact: true }).first()).toBeVisible();

    await page.goto(`/app/${slug}/settings/modules/departments`);
    // Each department opens from its row.
    await page.locator("summary").filter({ hasText: "Kitchen" }).click();
    const kitchen = page.getByRole("group", { name: "Modules for Kitchen" });
    await kitchen.getByLabel("Stock and Inventory").uncheck({ force: true });
    await kitchen.getByLabel("Food Safety").check({ force: true });
    await page
      .locator("form")
      .filter({ has: kitchen })
      .getByRole("button", { name: "Save" })
      .click();
    await expect(page.getByText("Department updated.")).toBeVisible();
  });

  await test.step("a Kitchen team member cannot open Stock", async () => {
    await page.goto(`/app/${slug}/settings/people?new=person`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Team member" });
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();
    await signIn(phone, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await phone.waitForURL("**/invite/**");
    await phone.getByRole("button", { name: "Accept invitation" }).click();
    await phone.waitForURL(/\/(account\/terms|app\/)/);
    if (phone.url().includes("/account/terms")) {
      await phone.getByLabel(/I have read and agree/).check();
      await phone.getByRole("button", { name: "Accept and continue" }).click();
    }
    await phone.waitForURL(`**/app/${slug}`);

    await page.goto(`/app/${slug}/settings/people`);
    await page.getByRole("link", { name: /Sam Staff/ }).click();
    await page.waitForURL(/\/settings\/people\/[0-9a-f-]{36}/);
    await page.goto(`${page.url()}?tab=departments`);
    const site = page.getByRole("group", { name: "Main site" });
    await site.getByLabel("Whole property (every department)").uncheck();
    await site.getByLabel("Kitchen", { exact: true }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();

    // First visit only: the acceptable use policy (one-time notice) may come first.
    await phone.goto(`/app/${slug}`);
    if (await phone.getByRole("heading", { name: "Before you start" }).count()) {
      await phone.getByLabel(/I have read and agree/).check();
      await phone.getByRole("button", { name: "Accept and continue" }).click();
      await phone.waitForURL(`**/app/${slug}`);
    }
    await phone.goto(`/app/${slug}/stock`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await phone.goto(`/app/${slug}/food-safety`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  });
});
