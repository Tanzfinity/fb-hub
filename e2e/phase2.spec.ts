import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const staff = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
};

test.skip(
  !owner.email || !staff.email,
  "Set E2E_OWNER_* and E2E_STAFF_* to run the end-to-end tests.",
);

async function signIn(page: Page, who: { email: string; password: string }, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("Phase 2: organisation setup, invitations, roles and access", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("signed-out users are sent to sign-in", async () => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp/);
  });

  await test.step("owner creates an organisation", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Arms");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Pub", { exact: true }).click();
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);
    await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
    // Home always has its three boxes, for a business that has nothing recorded yet too.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  await test.step("an unknown address keeps the menus", async () => {
    await page.goto(`/app/${slug}/no-such-page`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await page.getByRole("main").getByRole("link").last().click();
    await page.waitForURL(`**/app/${slug}`);
  });

  await test.step("a session that ran out leaves no number behind on the sign-in page", async () => {
    const kept = () => page.evaluate(() => sessionStorage.getItem("taventra-work"));
    await expect.poll(kept).not.toBeNull();
    const cookies = await page.context().cookies();
    await page.context().clearCookies();
    await page.goto(`/app/${slug}/tasks`);
    await page.waitForURL(/\/sign-in/);
    await expect.poll(kept).toBeNull();
    await page.context().addCookies(cookies);
    await page.goto(`/app/${slug}`);
  });

  await test.step("owner adds a department, an outlet and a second location", async () => {
    await page.goto(`/app/${slug}/settings/locations`);
    await page.getByLabel("Department name").fill("Kitchen");
    await page.getByLabel("Department type").selectOption("kitchen");
    await page.getByRole("button", { name: "Add department" }).click();
    await expect(page.getByText("Kitchen", { exact: true }).first()).toBeVisible();
    await page.getByLabel("Outlet name").fill("Garden bar");
    await page.getByRole("button", { name: "Add outlet" }).click();
    await expect(page.getByText("Garden bar")).toBeVisible();
    await page.goto(`/app/${slug}/settings/locations?new=property`);
    await page.locator("#new-name").fill("Second site");
    await page.getByRole("button", { name: "Add property" }).click();
    await expect(page.getByRole("main").getByText("Second site").first()).toBeVisible();
  });

  await test.step("owner switches property and collapses the menu", async () => {
    await page.goto(`/app/${slug}`);
    // One picker per layout (phone header, desktop context row); use the one on screen.
    const selector = page.getByLabel("Current property").filter({ visible: true });
    await expect(selector).toHaveValue(/.+/);
    await selector.selectOption({ label: "Second site" });
    // Switching re-renders the whole workspace, which can be slow on the small test database.
    await expect(page.locator('form[aria-busy="false"]').filter({ has: selector })).toBeVisible({
      timeout: 30_000,
    });
    await page.waitForLoadState("networkidle");
    await page.reload();
    await expect(
      page.getByLabel("Current property").filter({ visible: true }).locator("option:checked"),
    ).toHaveText("Second site");
    await selector.selectOption({ label: "Main site" });
  });

  await test.step("owner customises the dashboard", async () => {
    // The redesigned dashboard settings choose the "More for today" cards.
    await page.goto(`/app/${slug}/settings`);
    const dashboard = page.getByRole("group", { name: "Dashboard" });
    await dashboard.getByText("Shift handovers", { exact: true }).click();
    await page.getByRole("button", { name: "Save changes" }).last().click();
    await expect(page.getByText("Changes saved.").last()).toBeVisible();
    await page.goto(`/app/${slug}`);
    await expect(page.getByRole("heading", { name: "Shift handovers" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
  });

  await test.step("owner creates a custom role", async () => {
    await page.goto(`/app/${slug}/settings/roles?new=role`);
    await page.getByLabel("Role name").fill("Duty manager");
    await page.getByLabel("Start from").selectOption({ label: "Supervisor" });
    await page.getByRole("button", { name: "Create role" }).click();
    await page.waitForURL(`**/app/${slug}/settings/roles/*`);
    // The permissions of each area open from their row.
    await page.locator('details:has(input[value="locations.manage"]) > summary').click();
    await page.getByText("Create and edit locations, departments and outlets").click();
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
  });

  let inviteLink = "";
  await test.step("owner invites a team member", async () => {
    await page.goto(`/app/${slug}/settings/people?new=person`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Team member" });
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const linkInput = page.getByLabel("Invitation link");
    await expect(linkInput).toBeVisible();
    inviteLink = await linkInput.inputValue();
    expect(inviteLink).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
    await expect(page.getByText(staff.email, { exact: true })).toBeVisible();
  });

  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();

  await test.step("the invitee signs in from the link and joins", async () => {
    await staffPage.goto(new URL(inviteLink).pathname);
    await expect(
      staffPage.getByRole("heading", { name: "Join E2E Arms on Taventra Hub" }),
    ).toBeVisible();
    await staffPage.getByRole("link", { name: "I already have an account" }).click();
    await staffPage.getByLabel("Email address").fill(staff.email);
    await staffPage.getByLabel("Password").fill(staff.password);
    await staffPage.getByRole("button", { name: "Sign in" }).click();
    await staffPage.waitForURL("**/invite/**");
    await staffPage.getByRole("button", { name: "Accept invitation" }).click();
    // First visit only: accept the acceptable use policy (one-time notice).
    await staffPage.waitForURL(/\/(account\/terms|app\/)/);
    if (staffPage.url().includes("/account/terms")) {
      await staffPage.getByLabel(/I have read and agree/).check();
      await staffPage.getByRole("button", { name: "Accept and continue" }).click();
    }
    await staffPage.waitForURL(`**/app/${slug}`);
    // Team members have no management permissions, so Settings is hidden.
    await expect(staffPage.getByRole("link", { name: "Settings & permissions" })).toHaveCount(0);
    await expect(staffPage.getByText("Main site").filter({ visible: true }).first()).toBeVisible();
  });

  await test.step("a used link cannot be reused", async () => {
    await staffPage.goto(new URL(inviteLink).pathname);
    await expect(staffPage.getByText("This invitation has already been used")).toBeVisible();
  });

  await test.step("owner changes the member's role, then suspends them", async () => {
    await page.goto(`/app/${slug}/settings/people`);
    await page.getByRole("link", { name: new RegExp(staff.email) }).click();
    await page.waitForURL(/\/settings\/people\/[0-9a-f-]{36}/);
    await page.goto(`${page.url()}?tab=access`);
    await page.getByLabel("Role").selectOption({ label: "Supervisor" });
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
    await page.getByRole("button", { name: "Suspend access" }).click();
    await expect(page.getByText("Access suspended.")).toBeVisible();
  });

  await test.step("a suspended member loses access immediately", async () => {
    await staffPage.goto(`/app/${slug}`);
    await expect(staffPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  expect(consoleErrors).toEqual([]);
  await ownerCtx.close();
  await staffCtx.close();
});
