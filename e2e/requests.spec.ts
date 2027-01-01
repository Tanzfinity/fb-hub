import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Holiday and unavailability requests v2: My requests (part-day leave, one-off
 * unavailability, withdraw), a manager's question and the answer, the review page with
 * filters and an internal note the person never sees. Same accounts as phase2.spec.ts.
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
  !owner.email || !staff.email,
  "Set E2E_OWNER_* and E2E_STAFF_* to run the end-to-end tests.",
);

async function signIn(page: Page, who: { email: string; password: string }, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

function plusDays(days: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

test("Requests: holiday, unavailability, question and answer, review", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const staffCtx = await browser.newContext({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await staffCtx.newPage();

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Requests Bistro");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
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
  });

  await test.step("the team member asks for part of a day and a one-off unavailability", async () => {
    await phone.goto(`/app/${slug}/requests?new=leave`);
    await phone.getByText("Part of a day", { exact: true }).click();
    await phone.getByLabel("Date", { exact: true }).fill(plusDays(20));
    await phone.getByLabel("From", { exact: true }).fill("09:00");
    await phone.getByLabel("Until", { exact: true }).fill("13:00");
    await phone.getByRole("button", { name: "Send request" }).click();
    await expect(phone.getByText("Request sent. Your manager has been told.")).toBeVisible();
    // The same morning again is refused (overlap). The form closes once a request is sent.
    await phone.goto(`/app/${slug}/requests?new=leave`);
    await phone.getByText("Part of a day", { exact: true }).click();
    await phone.getByLabel("Date", { exact: true }).fill(plusDays(20));
    await phone.getByLabel("From", { exact: true }).fill("10:00");
    await phone.getByLabel("Until", { exact: true }).fill("11:00");
    await phone.getByRole("button", { name: "Send request" }).click();
    await expect(phone.getByText(/already have leave booked or requested/)).toBeVisible();

    await phone.goto(`/app/${slug}/requests?new=unavailability`);
    await phone.locator("#un-from").fill(plusDays(25));
    await phone.locator("#un-to").fill(plusDays(26));
    await phone.locator("#un-note").fill("College exams");
    await phone.getByRole("button", { name: "Send", exact: true }).click();
    await expect(phone.getByText("Unavailability saved.")).toBeVisible();
    // Unavailability never uses the allowance.
    await expect(phone.getByText(/Unavailability never uses your allowance/)).toBeVisible();
    const scroll = await phone.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(scroll).toBeLessThanOrEqual(0);
  });

  await test.step("the owner asks a question with an internal note from the review page", async () => {
    await page.goto(`/app/${slug}/approvals/requests`);
    await expect(page.getByRole("heading", { name: "Team requests" })).toBeVisible();
    const item = page.getByRole("listitem").filter({ hasText: "09:00–13:00" });
    await item.locator("summary").filter({ hasText: "note" }).click();
    await item.getByLabel("Note for the person").fill("Could you do the afternoon instead?");
    await item.getByRole("button", { name: "Ask a question" }).click();
    await expect(page.getByText("Question sent.")).toBeVisible();
  });

  await test.step("the team member answers; the request goes back to the manager", async () => {
    await phone.goto(`/app/${slug}/requests`);
    await expect(phone.getByRole("heading", { name: "Question for you" })).toBeVisible();
    await expect(phone.getByText("Question: Could you do the afternoon instead?")).toBeVisible();
    await phone.getByLabel("Your answer").fill("No, sorry: hospital appointment");
    await phone.getByRole("button", { name: "Send answer" }).click();
    await expect(phone.getByText("Answer sent.")).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Waiting for a decision" })).toBeVisible();
  });

  await test.step("the owner approves with an internal note the person never sees", async () => {
    await page.goto(`/app/${slug}/approvals/requests`);
    const item = page.getByRole("listitem").filter({ hasText: "09:00–13:00" });
    await item.locator("summary").filter({ hasText: "note" }).click();
    await item.getByLabel("Note for the person").fill("Approved, hope it goes well");
    await item.getByLabel("Internal note").fill("Cover with agency chef");
    await item.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Approved. They have been told.")).toBeVisible();

    await phone.goto(`/app/${slug}/requests`);
    await expect(phone.getByText("Manager's note: Approved, hope it goes well")).toBeVisible();
    await expect(phone.getByText("Cover with agency chef")).toHaveCount(0);
  });

  await test.step("the team member withdraws their unavailability; history is kept", async () => {
    const row = phone.getByRole("listitem").filter({ hasText: "College exams" });
    await row.getByRole("button", { name: "I can work again" }).click();
    await expect(phone.getByRole("heading", { name: "Withdrawn or cancelled" })).toBeVisible();
  });
});
