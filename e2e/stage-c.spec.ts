import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Redesign Stage C: the staff phone home, daily briefings with acknowledgement,
 * and reporting an issue (with a photo) that a manager resolves.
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

// A small red square, as a photo taken on the phone.
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGO4YGBAEmIY1TCqYfhqAAA+XjAQexaBIwAAAABJRU5ErkJggg==",
  "base64",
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

test("Stage C: staff home, briefings and issue reporting", async ({ browser }) => {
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
  let issueUrl = "";

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Brasserie");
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

  await test.step("owner publishes today's briefing", async () => {
    await page.goto(`/app/${slug}/briefings/new`);
    await page.getByLabel("Headline").fill("Busy lunch: two large parties");
    await page
      .getByLabel("Briefing", { exact: true })
      .fill("- Table 4 at 12:30, nut allergy\n- **Specials:** hake, lemon tart");
    await page.getByRole("button", { name: "Publish briefing" }).click();
    await page.waitForURL(/\/briefings\/[0-9a-f-]{36}/);
    await expect(page.getByText("Briefing published.")).toBeVisible();
    await expect(page.getByText("Nobody has marked it as read yet.")).toBeVisible();
  });

  await test.step("the team member gets the staff home and acknowledges the briefing", async () => {
    await phone.goto(`/app/${slug}`);
    await expect(phone.getByRole("heading", { name: "Today's briefing" })).toBeVisible();
    await expect(
      phone.getByRole("link", { name: /Busy lunch: two large parties/ }).first(),
    ).toBeVisible();
    const tabs = phone.getByRole("navigation", { name: "Main" }).last();
    for (const name of ["Today", "Me"])
      await expect(tabs.getByRole("link", { name, exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: /^Approvals/ })).toHaveCount(0);
    await expect(phone.getByRole("link", { name: /^Notifications/ })).toBeVisible();
    await shot(phone, "c1-staff-home");
    // The home card opens the briefing; it is marked as read there.
    await phone
      .getByRole("link", { name: /Busy lunch: two large parties/ })
      .first()
      .click();
    await phone.getByRole("button", { name: "I've read this" }).click();
    await expect(phone.getByText(/You marked this as read at/)).toBeVisible();
  });

  await test.step("the team member reports an issue with a photo", async () => {
    await phone.goto(`/app/${slug}/issues/new`);
    await phone.waitForURL("**/issues/new");
    await phone.getByRole("main").getByText("Maintenance", { exact: true }).click();
    await phone.getByLabel("What's wrong?").fill("Dishwasher leaking");
    await phone.getByLabel(/Details/).fill("Water pooling under the pass.");
    await phone.getByText("High", { exact: true }).click();
    await phone
      .getByLabel("Take or add a photo")
      .setInputFiles({ name: "leak.png", mimeType: "image/png", buffer: PHOTO });
    await expect(phone.getByAltText("Photo to send")).toBeVisible();
    await shot(phone, "c2-report-issue");
    await phone.getByRole("button", { name: "Send report" }).click();
    await phone.waitForURL(/\/issues\/[0-9a-f-]{36}/);
    issueUrl = new URL(phone.url()).pathname;
    await expect(phone.getByText(/your report has been sent/)).toBeVisible();
    await expect(phone.getByAltText("Photo of: Dishwasher leaking")).toBeVisible();
    // Staff cannot manage the issue.
    await expect(phone.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  });

  await test.step("the owner sees it first, resolves it, and the reporter is notified", async () => {
    await page.goto(`/app/${slug}/issues`);
    await page.getByRole("link", { name: /Dishwasher leaking/ }).click();
    await page.waitForURL(`**${issueUrl}`);
    await expect(page.getByAltText("Photo of: Dishwasher leaking")).toBeVisible();
    await page.getByLabel("Status").selectOption({ label: "Resolved" });
    await page.getByLabel("What was done?").fill("Engineer replaced the seal.");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/Issue resolved/).first()).toBeVisible();
    await shot(page, "c3-issue-resolved");

    await page.goto(`/app/${slug}/briefings`);
    await page.getByRole("link", { name: /Busy lunch/ }).click();
    await expect(page.getByText("Read by 1 person")).toBeVisible();

    await phone.goto(`/app/${slug}/notifications`);
    await expect(
      phone.getByText(/Your report has been resolved: Dishwasher leaking/),
    ).toBeVisible();
  });

  expect(consoleErrors).toEqual([]);

  await test.step("the Me page offers notifications on this device", async () => {
    await phone
      .getByRole("navigation", { name: "Main" })
      .last()
      .getByRole("link", { name: "Me", exact: true })
      .click();
    await phone.waitForURL(`**/app/${slug}/me`);
    await expect(
      phone.getByRole("heading", { name: "Notifications on this device" }),
    ).toBeVisible();
    await shot(phone, "c4-me");
  });

  await test.step("team members cannot publish briefings", async () => {
    await phone.goto(`/app/${slug}/briefings/new`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  await ownerCtx.close();
  await staffCtx.close();
});
