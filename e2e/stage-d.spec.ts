import { expect, test, type Page } from "@playwright/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Redesign Stage D: manager overview, approvals inbox, the Department Manager
 * role and department-level access, and the manager phone tab bar.
 * Same accounts as phase2.spec.ts.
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
  !owner.email || !staff.email,
  "Set E2E_OWNER_* and E2E_STAFF_* to run the end-to-end tests.",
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

async function addTask(page: Page, slug: string, title: string, place: string) {
  await page.goto(`/app/${slug}/tasks`);
  await page.getByText("New task", { exact: true }).click();
  await page.getByLabel("Task", { exact: true }).fill(title);
  await page.getByLabel("Property or department").selectOption({ label: place });
  await page.getByRole("button", { name: "Create task" }).click();
  await page.waitForURL(/\/tasks\/[0-9a-f-]{36}/);
}

test("Stage D: overview, approvals and department-level access", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const staffCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, phone])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("owner sets up a property with Kitchen and Bar", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Grand Hotel");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Hotel", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    await page.goto(`/app/${slug}/settings/modules`);
    const tasks = page.getByRole("listitem").filter({ hasText: /^Task Management/ });
    await expect(tasks).toBeVisible(); // wait for the page, not the loading screen
    if (await tasks.getByRole("button", { name: "Switch on" }).count()) {
      await tasks.getByRole("button", { name: "Switch on" }).click();
      await expect(page.getByText("Module switched on.")).toBeVisible();
    }

    await page.goto(`/app/${slug}/settings/locations`);
    for (const [name, kind] of [
      ["Kitchen", "Kitchen"],
      ["Bar", "Bar"],
    ]) {
      await page.getByLabel("Department name").fill(name);
      await page.getByLabel("Department type").selectOption({ label: kind });
      await page.getByRole("button", { name: "Add department" }).click();
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    }
  });

  await test.step("owner invites a Department Manager and limits them to the Kitchen", async () => {
    await page.goto(`/app/${slug}/settings/people?new=person`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Department Manager" });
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

    await page.goto(`/app/${slug}/settings/people`);
    await page.getByRole("link", { name: /Sam Staff/ }).click();
    await page.waitForURL(/\/settings\/people\/[0-9a-f-]{36}/);
    await page.goto(`${page.url()}?tab=departments`);
    const site = page.getByRole("group", { name: "Main site" });
    await site.getByLabel("Whole property (every department)").uncheck();
    await site.getByLabel("Kitchen", { exact: true }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
  });

  await test.step("owner adds Kitchen and Bar tasks and an issue nobody owns", async () => {
    await addTask(page, slug, "Descale the combi oven", "Main site · Kitchen");
    await addTask(page, slug, "Deep clean the bar fridges", "Main site · Bar");
    await page.goto(`/app/${slug}/issues/new`);
    await page.getByRole("main").getByText("Maintenance", { exact: true }).click();
    await page.getByLabel("What's wrong?").fill("Lift out of order");
    await page.getByRole("button", { name: "Send report" }).click();
    await page.waitForURL(/\/issues\/[0-9a-f-]{36}/);
  });

  await test.step("the owner's overview and approvals inbox", async () => {
    await page.goto(`/app/${slug}`);
    await expect(page.getByRole("list", { name: "Today at a glance" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Departments today" })).toBeVisible();
    await shot(page, "d1-overview");
    await page.goto(`/app/${slug}/approvals`);
    // The row's title and its Open button both link the issue.
    await expect(
      page.locator("#issues").getByRole("link", { name: "Lift out of order" }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "I'll take it" }).click();
    await expect(page.getByText("You now own this issue.")).toBeVisible();
    await expect(page.getByText("Nothing waiting for you")).toBeVisible();
  });

  await test.step("the Kitchen manager sees Kitchen work only, on the manager phone bar", async () => {
    await phone.goto(`/app/${slug}`);
    const tabs = phone.getByRole("navigation", { name: "Main" }).last();
    // A department manager's phone bar opens on their own department (22/12/2026).
    for (const name of ["Home", "My work", "Rota", "Menu"])
      await expect(tabs.getByText(name, { exact: true })).toBeVisible();
    await phone.goto(`/app/${slug}/tasks?view=team`);
    await expect(phone.getByText("Descale the combi oven")).toBeVisible();
    await expect(phone.getByText("Deep clean the bar fridges")).toHaveCount(0);
    await shot(phone, "d2-dept-manager-tasks");
  });

  expect(consoleErrors).toEqual([]);

  await ownerCtx.close();
  await staffCtx.close();
});
