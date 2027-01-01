import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Platform admin: Businesses list and detail, suspending and reactivating a
 * business (members lose access and see why), module grants, and the
 * activity log. The owner test account must be a platform admin while this
 * runs (granted and removed by the test runner, never left in place).
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const staff = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
};
const shots = process.env.E2E_SCREENSHOT_DIR;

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

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

test("Platform admin: businesses, suspension and module grants", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const page = await (await browser.newContext()).newPage();
  const phone = await (
    await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    })
  ).newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, phone])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("a business with an owner and a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Admin Cafe");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);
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
    // First visit only: accept the acceptable use policy (one-time notice).
    await phone.waitForURL(/\/(account\/terms|app\/)/);
    if (phone.url().includes("/account/terms")) {
      await phone.getByLabel(/I have read and agree/).check();
      await phone.getByRole("button", { name: "Accept and continue" }).click();
    }
    await phone.waitForURL(`**/app/${slug}`);
  });

  await test.step("team members cannot open the admin area", async () => {
    await phone.goto("/admin/businesses");
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
    // The browser logs the expected 404 as a console error; it is the point of this step.
    consoleErrors.splice(0, consoleErrors.length);
  });

  await test.step("the admin finds the business with its counts", async () => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Admin sections" })
      .getByRole("link", { name: "Businesses", exact: true })
      .click();
    await page.getByLabel("Search").fill(slug);
    await page.getByRole("button", { name: "Show" }).click();
    const row = page.getByRole("row").filter({ hasText: "E2E Admin Cafe" });
    await expect(row).toBeVisible();
    await expect(row.getByRole("cell").nth(2)).toHaveText("2"); // people
    await shot(page, "pa1-businesses");
    await row.getByRole("link", { name: "E2E Admin Cafe" }).click();
    await expect(page.getByRole("heading", { name: "E2E Admin Cafe" })).toBeVisible();
    await expect(page.getByText(/Team member 1/)).toBeVisible();
  });

  await test.step("ending a module grant and granting it again is logged", async () => {
    await page.getByRole("button", { name: "End the Events and Banqueting grant" }).click();
    // The success message outlives the form it came from.
    await expect(page.getByText(/^Grant ended\. The module's records are kept/)).toBeVisible();
    // The grant's row (and its message) goes; the module shows as not granted.
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: /^Events and Banqueting/ })
        .getByText("Not granted"),
    ).toBeVisible();
    await page
      .getByLabel("Module", { exact: true })
      .selectOption({ label: "Events and Banqueting" });
    await page.getByRole("button", { name: "Grant module" }).click();
    await expect(page.getByText("Module granted.")).toBeVisible();
    await expect(page.getByText("Grant ended", { exact: true })).toBeVisible();
  });

  await test.step("suspending locks members out and tells them why; reactivating restores access", async () => {
    await page.getByLabel("Reason (shown to the business)").fill("Invoice 1042 unpaid");
    await page.getByRole("button", { name: "Suspend business" }).click();
    await expect(page.getByText(/Business suspended/)).toBeVisible();
    await shot(page, "pa2-detail");

    await phone.goto(`/app/${slug}`);
    await phone.waitForURL(`**/suspended/${slug}`);
    await expect(phone.getByRole("heading", { name: "E2E Admin Cafe is suspended" })).toBeVisible();
    await expect(phone.getByText("Reason: Invoice 1042 unpaid")).toBeVisible();
    await shot(phone, "pa3-suspended");

    await page.getByRole("button", { name: "Reactivate business" }).click();
    await expect(page.getByText("Business reactivated.")).toBeVisible();
    await phone.goto(`/app/${slug}`);
    await expect(phone.getByRole("heading", { name: "E2E Admin Cafe is suspended" })).toHaveCount(
      0,
    );
    await expect(phone).toHaveURL(new RegExp(`/app/${slug}`));
  });

  await test.step("the overview lists the actions", async () => {
    await page.goto("/admin");
    await expect(page.getByText("Suspended", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Reactivated", { exact: true }).first()).toBeVisible();
  });

  expect(consoleErrors).toEqual([]);
});
