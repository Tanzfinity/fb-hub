import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 4: team profiles, onboarding, certificates, skills, training courses,
 * quiz scoring, and the exit criterion — approving a procedure change assigns
 * its linked course automatically. Same accounts as phase2.spec.ts.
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

test("Phase 4: team records, training and procedure-triggered training", async ({ browser }) => {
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
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);

    await page.goto(`/app/${slug}/settings/modules`);
    await page
      .getByRole("listitem")
      .filter({ hasText: /^Staff Management/ })
      .getByRole("button", { name: "Switch on" })
      .click();
    await expect(page.getByText("Module switched on.")).toBeVisible();

    await page.goto(`/app/${slug}/settings/people`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Team member" });
    await page.getByLabel("Property", { exact: true }).selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();

    await signIn(staffPage, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await staffPage.waitForURL("**/invite/**");
    await staffPage.getByRole("button", { name: "Accept invitation" }).click();
    await staffPage.waitForURL(`**/app/${slug}`);
  });

  await test.step("owner sets up onboarding, a profile, a certificate and skills", async () => {
    await page.goto(`/app/${slug}/staff/onboarding`);
    await page.getByRole("button", { name: "Add suggested steps" }).click();
    await expect(page.getByText("Contract signed")).toBeVisible();

    await page.goto(`/app/${slug}/staff/skills`);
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

    await page.getByRole("button", { name: "Mark done: Contract signed" }).click();
    await expect(page.getByText("Step marked as done.")).toBeVisible();

    await page.getByText("Add a certificate").click();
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
    await expect(page.getByText(/Level 2 Food Hygiene and Safety/)).toBeVisible();
  });

  await test.step("owner writes a procedure and a linked course, then publishes the course", async () => {
    await page.goto(`/app/${slug}/sops/new`);
    await page.getByLabel("Title").fill("Allergen handling");
    await page
      .getByLabel("Procedure")
      .fill("# Steps\n1. Check the allergen matrix for every order");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.waitForURL(/\/sops\/[0-9a-f-]{36}$/);
    const sopUrl = new URL(page.url()).pathname;

    await page.goto(`/app/${slug}/training/courses/new`);
    await page.getByLabel("Title", { exact: true }).fill("Allergen awareness");
    await page.getByLabel("Linked procedure").selectOption({ label: "Allergen handling" });
    await expect(page.getByLabel(/assign this course to everyone/)).toBeChecked();
    await page.getByLabel("Lesson title").fill("The 14 allergens");
    await page
      .getByLabel("Content")
      .fill("Celery, cereals containing gluten, crustaceans, eggs, fish…");
    await page.getByRole("button", { name: "Add question" }).click();
    await page.getByLabel("Question", { exact: true }).fill("Is celery one of the 14 allergens?");
    await page.getByLabel("Answer 1", { exact: true }).fill("Yes");
    await page.getByLabel("Answer 2", { exact: true }).fill("No");
    await shot(page, "08-course-editor");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.waitForURL(/\/training\/courses\/[0-9a-f-]{36}$/);
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Course published.")).toBeVisible();

    // Exit criterion: approving the procedure assigns the linked course.
    await page.goto(sopUrl);
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByText("Submitted for approval.")).toBeVisible();
    await page.getByRole("button", { name: "Approve and publish" }).click();
    await expect(page.getByText("Approved and published.")).toBeVisible();
  });

  await test.step("the member is assigned automatically, fails once, then passes", async () => {
    await staffPage.goto(`/app/${slug}/training`);
    await staffPage.getByRole("link", { name: /Allergen awareness/ }).click();
    await staffPage.waitForURL("**/training/assignments/*");
    await expect(staffPage.getByRole("heading", { name: "The 14 allergens" })).toBeVisible();

    await staffPage.getByText("No", { exact: true }).click();
    await staffPage.getByRole("button", { name: "Submit answers" }).click();
    await expect(staffPage.getByText(/You scored 0%/)).toBeVisible();

    await staffPage.getByText("Yes", { exact: true }).click();
    await staffPage.getByRole("button", { name: "Submit answers" }).click();
    await expect(staffPage.getByText("Well done — you passed with 100%.")).toBeVisible();
    await expect(staffPage.getByText(/You completed this training/)).toBeVisible();
    await shot(staffPage, "09-training-passed");
  });

  await test.step("the member sees their own record only", async () => {
    await staffPage.goto(`/app/${slug}/staff`);
    await staffPage.waitForURL(`**${staffProfileUrl}`);
    await expect(staffPage.getByText("In-house training", { exact: true })).toBeVisible();
    await expect(staffPage.getByText("Commis chef")).toBeVisible();
    await expect(staffPage.getByRole("button", { name: "Save details" })).toHaveCount(0);
  });

  await test.step("the owner sees the completion", async () => {
    await page.goto(`/app/${slug}/training`);
    await page
      .getByRole("main")
      .getByRole("link", { name: /Allergen awareness/ })
      .last()
      .click();
    await expect(page.getByText(/Passed .* · 100%/)).toBeVisible();
    await expect(
      page.getByText("Assigned when the linked procedure changed").first(),
    ).toBeVisible();
    await shot(page, "10-course-progress");
  });

  // Checked before the next step, whose 404 responses are expected.
  expect(consoleErrors).toEqual([]);

  await test.step("team members cannot reach management pages", async () => {
    for (const path of ["training/courses/new", "staff/onboarding"]) {
      const res = await staffPage.goto(`/app/${slug}/${path}`);
      expect(res?.status()).toBe(404);
    }
  });

  await ownerCtx.close();
  await staffCtx.close();
});
