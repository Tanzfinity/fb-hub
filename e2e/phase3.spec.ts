import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Phase 3: Daily Operations (incl. offline), corrective actions, SOP approval
 * and acknowledgement, shift handovers, tasks, Action Centre and notifications.
 * Same accounts as phase2.spec.ts; each run creates its own organisation.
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

test("Phase 3: daily operations, procedures, handovers, tasks and the Action Centre", async ({
  browser,
}) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, staffPage]) {
    p.on("console", (m) => {
      // Requests made while deliberately offline are expected to fail.
      if (m.type() === "error" && !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(m.text()))
        consoleErrors.push(m.text());
    });
  }

  await test.step("owner creates an organisation and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Kitchen");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);
    await expect(page.getByRole("heading", { name: "Needs you" })).toBeVisible();

    // The platform admin granted every module, so Tasks is on.
    await page.goto(`/app/${slug}/settings/modules`);
    // Granting switched it on.
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: /^Task/ })
        .getByRole("button", { name: "Switch off" }),
    ).toBeVisible();

    await page.goto(`/app/${slug}/settings/people?new=person`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Team member" });
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();

    await signIn(staffPage, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await staffPage.waitForURL("**/invite/**");
    await staffPage.getByRole("button", { name: "Accept invitation" }).click();
    // First visit only: accept the acceptable use policy (one-time notice).
    await staffPage.waitForURL(/\/(account\/terms|app\/)/);
    if (staffPage.url().includes("/account/terms")) {
      await staffPage.getByLabel(/I have read and agree/).check();
      await staffPage.getByRole("button", { name: "Accept and continue" }).click();
    }
    await staffPage.waitForURL(`**/app/${slug}`);
  });

  await test.step("owner builds a checklist with a temperature check", async () => {
    await page.goto(`/app/${slug}/checklists/templates/new`);
    await page.getByLabel("Name", { exact: true }).fill("Opening checks");
    await page.getByLabel("Due by").fill("23:59");
    await page.getByLabel("What to check").first().fill("Hand-wash station stocked");
    await page.getByRole("button", { name: "Temperature", exact: true }).click();
    await page.getByLabel("What to check").nth(1).fill("Walk-in fridge");
    await expect(page.getByLabel("Maximum")).toHaveValue("5");
    await shot(page, "01-checklist-builder");
    await page.getByRole("button", { name: "Save and publish" }).click();
    await page.waitForURL(`**/checklists/templates?saved=*`);
    await expect(page.getByText("Opening checks")).toBeVisible();
  });

  await test.step("staff complete the checklist, partly offline", async () => {
    await staffPage.goto(`/app/${slug}/checklists`);
    await expect(staffPage.getByText("Opening checks")).toBeVisible();
    await staffPage.getByRole("button", { name: "Start" }).first().click();
    await staffPage.waitForURL("**/checklists/runs/*");

    await staffCtx.setOffline(true);
    await expect(staffPage.getByText("You're offline")).toBeVisible();
    await staffPage.getByRole("button", { name: "Mark as done" }).click();
    await expect(staffPage.getByText("1 answer saved on this device")).toBeVisible();
    await expect(staffPage.getByRole("button", { name: "Complete checklist" })).toBeDisabled();
    await shot(staffPage, "02-runner-offline");

    await staffCtx.setOffline(false);
    await expect(staffPage.getByText("1 answer sent.")).toBeVisible();

    await staffPage.getByLabel("Walk-in fridge").fill("9");
    await staffPage.getByRole("button", { name: "Record" }).click();
    await expect(staffPage.getByText("Outside the safe range")).toBeVisible();
    await shot(staffPage, "03-runner-out-of-range");
    await staffPage.getByRole("button", { name: "Complete checklist" }).click();
    await expect(staffPage.getByText(/Completed by/)).toBeVisible();
  });

  await test.step("the out-of-range reading reaches the owner and is resolved", async () => {
    await page.goto(`/app/${slug}`);
    await expect(page.getByRole("link", { name: /Walk-in fridge/ }).first()).toBeVisible();
    await shot(page, "04-dashboard-action-centre");
    await page.goto(`/app/${slug}/actions?tab=corrective`);
    await page.locator("summary").filter({ hasText: "What was done?" }).click();
    await page
      .getByLabel("What was done?")
      .fill("Moved stock to fridge 2 and called the engineer.");
    await page.getByRole("button", { name: "Mark as resolved" }).click();
    await expect(page.getByText("Corrective action resolved.")).toBeVisible();
    await expect(page.getByText("No open corrective actions.")).toBeVisible();
    await page.goto(`/app/${slug}/actions?tab=resolved`);
    await expect(page.getByText(/Moved stock to fridge 2/)).toBeVisible();
  });

  await test.step("owner writes, submits and approves a procedure", async () => {
    await page.goto(`/app/${slug}/sops/new`);
    await page.getByLabel("Title").fill("Handwashing");
    await page
      .getByRole("textbox", { name: "Procedure" })
      .fill("# Steps\n1. Wet hands\n2. **Soap** for 20 seconds");
    await page.getByLabel("Summary of changes").fill("First version");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.waitForURL(`**/sops/*`);
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByText("Submitted for approval.")).toBeVisible();
    await page.getByRole("button", { name: "Approve and publish" }).click();
    await expect(page.getByText("Approved and published.")).toBeVisible();
    await expect(page.getByText(/Version 1 · approved/)).toBeVisible();
    await expect(page.getByText(/Acknowledged: \d of 2/)).toBeVisible();
  });

  await test.step("staff are asked to read it and acknowledge", async () => {
    await staffPage.goto(`/app/${slug}/actions`);
    await staffPage.getByRole("link", { name: /Handwashing/ }).click();
    await expect(staffPage.getByRole("heading", { name: "Steps" })).toBeVisible();
    await shot(staffPage, "05-sop-acknowledge");
    await staffPage.getByRole("button", { name: "I have read and understood this" }).click();
    await expect(staffPage.getByText(/You acknowledged this version/)).toBeVisible();
  });

  await test.step("staff write a handover; the owner acknowledges it and makes a task", async () => {
    await staffPage.goto(`/app/${slug}/handovers/new`);
    await staffPage.getByLabel("Summary").fill("Busy lunch, ran low on chips.");
    await staffPage.getByRole("button", { name: "Maintenance", exact: true }).click();
    await staffPage.getByLabel("Details").fill("Dishwasher leaking at the door seal");
    await staffPage.getByRole("button", { name: "Submit shift handover" }).click();
    await staffPage.waitForURL(`**/handovers/*`);
    await expect(
      staffPage.getByText("Waiting for the incoming manager to acknowledge."),
    ).toBeVisible();

    await page.goto(`/app/${slug}/notifications`);
    await page
      .getByRole("main")
      .getByRole("link", { name: /Handover:/ })
      .first()
      .click();
    await page.waitForURL(`**/handovers/*`);
    await page.getByRole("button", { name: "Acknowledge shift handover" }).click();
    await expect(page.getByText("Shift handover acknowledged.")).toBeVisible();
    await page.getByRole("button", { name: "Make it a task" }).click();
    await expect(page.getByText("Task created from this issue.")).toBeVisible();
    await shot(page, "06-handover");
  });

  await test.step("owner assigns a task; staff complete it", async () => {
    await page.goto(`/app/${slug}/tasks?new=task`);
    await page.getByLabel("Task", { exact: true }).fill("Deep clean the fryer");
    await page.getByLabel("Assign to").selectOption({ label: "Sam Staff" });
    await page.getByRole("button", { name: "Create task" }).click();
    await page.waitForURL(`**/tasks/*`);

    await staffPage.goto(`/app/${slug}/tasks`);
    await staffPage.getByRole("link", { name: /Deep clean the fryer/ }).click();
    await staffPage.getByRole("button", { name: "Mark as done" }).click();
    await expect(staffPage.getByText("Task completed.")).toBeVisible();

    await page.goto(`/app/${slug}/search?q=fryer`);
    await expect(page.getByRole("link", { name: /Deep clean the fryer/ })).toBeVisible();
    await page.goto(`/app/${slug}/tasks`);
    // Tasks is a page of the Operations menu: its line opens from the header and marks this page.
    await page
      .getByRole("navigation", { name: "Main menu" })
      .getByRole("button", { name: "Operations" })
      .click();
    await expect(
      page
        .getByRole("banner")
        .getByRole("link", { name: /^Tasks/ })
        .first(),
    ).toHaveAttribute("aria-current", "page");
  });

  // Checked before the next step, whose 404 responses are expected.
  expect(consoleErrors).toEqual([]);

  await test.step("team members cannot reach management pages", async () => {
    for (const path of ["checklists/templates/new", "sops/new"]) {
      await staffPage.goto(`/app/${slug}/${path}`);
      // Workspace pages stream (instant loading screen), so the status can be 200;
      // what matters is that the person sees "Page not found" and nothing else.
      await expect(staffPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    }
  });

  await ownerCtx.close();
  await staffCtx.close();
});
