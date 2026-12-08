import { expect, test, type Page } from "@playwright/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Phase 6A: the Action Centre. A team member submits a handover; the owner
 * sees it in the Action Centre, takes it, snoozes it, brings it back, hands it
 * back and saves the escalation settings. The team member sees no owner or
 * snooze controls. Same accounts as phase2.spec.ts.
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

test("Phase 6A/6B: Action Centre owners, snooze, settings and the Today screen", async ({
  browser,
}) => {
  const slug = `e2e-ac-${Date.now().toString(36)}`;
  const page = await (await browser.newContext()).newPage();
  const staffPage = await (await browser.newContext()).newPage();

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Action Centre");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    await page.goto(`/app/${slug}/settings/people`);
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

  await test.step("team member submits a handover", async () => {
    await staffPage.goto(`/app/${slug}/handovers/new`);
    await staffPage.getByLabel("Summary").fill("Quiet evening, fryer oil changed.");
    await staffPage.getByRole("button", { name: "Submit handover" }).click();
    await expect(
      staffPage.getByText("Waiting for the incoming manager to acknowledge."),
    ).toBeVisible();
  });

  const item = () =>
    page.getByRole("main").getByRole("listitem").filter({ hasText: "Handover to acknowledge" });
  const manage = async () => {
    const details = item().locator("details");
    if (!(await details.getAttribute("open"))) await details.locator("summary").click();
    return details;
  };

  await test.step("owner takes, snoozes, brings back and hands back the item", async () => {
    await page.goto(`/app/${slug}/actions`);
    await expect(item()).toBeVisible();
    await (await manage()).getByRole("button", { name: "I'll deal with it" }).click();
    await expect(page.getByText("You're now dealing with it.")).toBeVisible();

    await page.goto(`/app/${slug}/actions?owner=me`);
    await expect(item()).toContainText("With ");
    const d = await manage();
    await d.getByLabel("Snooze for").selectOption("4");
    await d.getByLabel("Reason (optional)").fill("Will read after service");
    await d.getByRole("button", { name: "Snooze" }).click();
    await expect(page.getByText("Item snoozed.")).toBeVisible();

    await page.goto(`/app/${slug}/actions`);
    await expect(page.getByRole("heading", { name: "Snoozed (1)" })).toBeVisible();
    await expect(page.getByText(/Snoozed until .* · Will read after service/)).toBeVisible();
    await shot(page, "6a-snoozed");
    await (await manage()).getByRole("button", { name: "Bring back now" }).click();
    await expect(page.getByText("Item is back in the list.")).toBeVisible();

    await page.goto(`/app/${slug}/actions`);
    await expect(page.getByRole("heading", { name: /Snoozed/ })).toHaveCount(0);
    await (await manage()).getByRole("button", { name: "Hand back" }).click();
    await expect(page.getByText("Item handed back.")).toBeVisible();
  });

  await test.step("owner saves escalation settings", async () => {
    await page.goto(`/app/${slug}/actions`);
    await page.getByLabel("Raise priority after (hours)").fill("6");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Settings saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Raise priority after (hours)")).toHaveValue("6");
  });

  await test.step("owner runs the day from the Today screen", async () => {
    await page.goto(`/app/${slug}`);
    const menu = page.getByRole("navigation", { name: "Main" });
    // Today sits in the Briefing group: a tab with a panel when it holds more than one page.
    const briefing = menu.getByRole("button", { name: "Briefing" });
    if ((await briefing.count()) > 0) await briefing.click();
    await menu.getByRole("link", { name: "Today", exact: true }).click();
    await page.waitForURL(`**/app/${slug}/today`);
    await expect(page.getByRole("heading", { name: "Today at Main site" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Do now" })).toBeVisible();
    await expect(page.getByText("Handover to acknowledge: ")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Latest handover" })).toBeVisible();
    await expect(page.getByText(/Quiet evening, fryer oil changed\./)).toBeVisible();
    await shot(page, "6b-today");
  });

  await test.step("team member sees no owner or snooze controls or settings", async () => {
    await staffPage.goto(`/app/${slug}/actions`);
    await expect(staffPage.getByRole("heading", { name: "Action Centre" })).toBeVisible();
    await expect(staffPage.getByText("Owner and snooze")).toHaveCount(0);
    await expect(staffPage.getByRole("heading", { name: "Priorities and alerts" })).toHaveCount(0);
    await staffPage.goto(`/app/${slug}/today`);
    await expect(staffPage.getByText(/Your day is on the Overview page/)).toBeVisible();
  });
});
