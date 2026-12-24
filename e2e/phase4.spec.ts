import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Phase 4: team profiles, onboarding, certificates and skills.
 * (Training courses were removed on 02/12/2026.) Same accounts as phase2.spec.ts.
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

function inTenDays() {
  const d = new Date();
  d.setDate(d.getDate() + 10);
  return d.toISOString().slice(0, 10);
}

test("Phase 4: team records — profiles, onboarding, certificates and skills", async ({
  browser,
}) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, staffPage])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  let staffProfileUrl = "";

  await test.step("owner sets up the workspace, switches on Team and invites a member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Bistro");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    await page.goto(`/app/${slug}/settings/modules`);
    // Granting switched it on.
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: /^Staff Management/ })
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

  await test.step("owner sets up onboarding, a profile, a certificate and skills", async () => {
    await page.goto(`/app/${slug}/staff/onboarding`);
    await page.getByRole("button", { name: "Add suggested steps" }).click();
    await expect(page.getByText("Contract signed").last()).toBeVisible();

    await page.goto(`/app/${slug}/staff/skills?new=1`);
    await page.getByLabel("Skill", { exact: true }).fill("Barista");
    await page.getByRole("button", { name: "Add skill" }).click();
    await expect(page.getByRole("columnheader", { name: "Barista" })).toBeVisible();

    await page.goto(`/app/${slug}/staff`);
    await page.getByRole("link", { name: /Sam Staff/ }).click();
    await page.waitForURL(`**/staff/*`);
    staffProfileUrl = new URL(page.url()).pathname;
    await page.getByLabel("Job title").fill("Commis chef");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await page.goto(`${staffProfileUrl}?tab=onboarding`);
    await page.getByRole("button", { name: "Mark done: Contract signed" }).click();
    await expect(page.getByText("Step marked as done.")).toBeVisible();

    await page.goto(`${staffProfileUrl}?tab=qualifications`);
    await page
      .getByRole("main")
      .getByText("Add a certificate")
      .filter({ visible: true })
      .first()
      .click();
    await page.getByLabel("Certificate", { exact: true }).fill("Level 2 Food Hygiene and Safety");
    await page.getByLabel("Expires on").fill(inTenDays());
    await page.getByRole("button", { name: "Save certificate" }).click();
    await expect(page.getByText("Certificate added.")).toBeVisible();
    await expect(page.getByText("Expiring soon")).toBeVisible();

    await page.getByLabel("Level for Barista").selectOption({ label: "Competent" });
    await page.getByRole("button", { name: "Save: Barista" }).click();
    await expect(page.getByText("Saved.").last()).toBeVisible();
    await shot(page, "07-staff-profile");

    await page.goto(`/app/${slug}/actions`);
    // The redesigned item also carries a screen-reader copy of its title.
    await expect(page.getByText(/Level 2 Food Hygiene and Safety/).first()).toBeVisible();
  });

  await test.step("the member sees their own record only", async () => {
    await staffPage.goto(`/app/${slug}/staff`);
    await staffPage.waitForURL(`**${staffProfileUrl}`);
    await expect(staffPage.getByText("Commis chef")).toBeVisible();
    await expect(staffPage.getByRole("button", { name: "Save details" })).toHaveCount(0);
    await staffPage.goto(`${staffProfileUrl}?tab=qualifications`);
    await expect(staffPage.getByText("Level 2 Food Hygiene and Safety")).toBeVisible();
  });

  // Checked before the next step, whose 404 responses are expected.
  expect(consoleErrors).toEqual([]);

  await test.step("team members cannot reach management pages", async () => {
    for (const path of ["staff/onboarding", "training"]) {
      await staffPage.goto(`/app/${slug}/${path}`);
      // Workspace pages stream (instant loading screen), so the status can be 200;
      // what matters is that the person sees "Page not found" and nothing else.
      await expect(staffPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    }
  });

  await ownerCtx.close();
  await staffCtx.close();
});
