import { expect, type Page } from "@playwright/test";
import { openAddShift } from "./support/rota";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Stage H1: the rota. Draft shifts, Working Time warnings, publishing, open
 * shifts claimed by staff, leave requests, and both decided in Approvals.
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

/** Next week's Monday in London (YYYY-MM-DD). */
function nextMonday() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

async function addShift(
  page: Page,
  opts: { who: string; dayIndex: number; start: string; end: string; role?: string },
) {
  const who = page.getByLabel("Who");
  await openAddShift(page);
  await expect(who).toBeVisible();
  const option = who.locator("option").filter({ hasText: opts.who }).first();
  await who.selectOption((await option.getAttribute("value")) ?? "");
  await page.getByLabel("Day", { exact: true }).selectOption({ index: opts.dayIndex });
  await page.getByLabel("Start", { exact: true }).fill(opts.start);
  await page.getByLabel("Finish").fill(opts.end);
  if (opts.role) await page.getByLabel("Role on this shift").fill(opts.role);
  const add = page.getByRole("button", { name: "Add shift" });
  await add.click();
  await expect(page.getByText("Shift added as a draft.").last()).toBeVisible();
  await expect(add).toBeEnabled(); // the form has reset for the next shift
}

/** Publishes the week from the rota board (R1 publish dialog). */
async function publishWeek(page: Page) {
  await page.getByRole("button", { name: "Publish rota" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish this week" });
  await dialog.getByRole("checkbox").last().check();
  const reasons = dialog.getByRole("textbox");
  for (let i = 0; i < (await reasons.count()); i++) {
    await reasons.nth(i).fill("Agreed with the team");
  }
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
}

test("Stage H1: rota, open shifts, leave and approvals", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const week = nextMonday();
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

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Rota Bistro");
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

  await test.step("owner drafts next week, sees a Working Time warning and publishes", async () => {
    await page.goto(`/app/${slug}/rota?week=${week}`);
    await expect(page.getByRole("heading", { name: "Rota", exact: true })).toBeVisible();
    await addShift(page, {
      who: "Sam Staff",
      dayIndex: 0,
      start: "14:00",
      end: "23:00",
      role: "Floor",
    });
    await addShift(page, { who: "Sam Staff", dayIndex: 1, start: "07:00", end: "15:00" });
    await addShift(page, {
      who: "Open shift (anyone can claim)",
      dayIndex: 4,
      start: "18:00",
      end: "23:30",
      role: "Bar",
    });

    // The warning waits behind the small "1 warning" button beside the week line.
    await page.locator("summary").filter({ hasText: "1 warning" }).click();
    await expect(page.getByText("1 Working Time warning")).toBeVisible();
    const grid = page.getByRole("table");
    await expect(
      grid.getByRole("button", { name: /Only 8 h rest before this shift/ }).first(),
    ).toBeAttached();
    await shot(page, "h1-rota-draft");

    await publishWeek(page);
    await expect(page.getByRole("button", { name: "All published" })).toBeDisabled();
  });

  await test.step("the team member sees the rota on the phone and claims the open shift", async () => {
    await phone.goto(`/app/${slug}`);
    await expect(phone.getByText(/^Next shift: .*14:00–23:00/).first()).toBeVisible();
    const tabs = phone.getByRole("navigation", { name: "Main" }).last();
    // Staff phone bar: "Rota" opens their own rota page.
    await tabs.getByRole("link", { name: "Rota", exact: true }).click();
    await phone.waitForURL(`**/app/${slug}/rota/me`);
    await phone.goto(`/app/${slug}/rota?week=${week}`);
    await expect(phone.getByText("Draft", { exact: true })).toHaveCount(0);
    await phone.getByRole("button", { name: "Claim" }).click();
    await expect(phone.getByText("Asked. Your manager will let you know.")).toBeVisible();
    await shot(phone, "h2-staff-rota");
  });

  await test.step("the team member asks for leave and marks a day they can't work", async () => {
    await phone.goto(`/app/${slug}/rota/me`);
    await expect(phone.getByRole("heading", { name: "Upcoming shifts" })).toBeVisible();
    await phone.getByRole("link", { name: "Request holiday or leave" }).click();
    await expect(phone.getByRole("heading", { name: "My requests" })).toBeVisible();
    const day = new Date(`${week}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 9);
    const iso = day.toISOString().slice(0, 10);
    await phone.getByLabel("First day").fill(iso);
    await phone.getByLabel("Last day").fill(iso);
    await phone.locator("#lr-note").fill("Family wedding");
    await phone.getByRole("button", { name: "Send request" }).click();
    await expect(phone.getByText("Request sent. Your manager has been told.")).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Waiting for a decision" })).toBeVisible();

    await phone.goto(`/app/${slug}/requests?new=unavailability`);
    await phone.getByText("Every week", { exact: true }).click();
    await phone.getByLabel("Day of the week").selectOption({ label: "Wed" });
    await phone.getByRole("button", { name: "Send", exact: true }).click();
    await expect(phone.getByText(/Unavailability saved|Sent to your manager/)).toBeVisible();
    await shot(phone, "h3-my-requests");
  });

  await test.step("owner decides both in Approvals", async () => {
    await page.goto(`/app/${slug}/approvals`);
    await expect(page.getByRole("heading", { name: "Open-shift claims" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Leave requests" })).toBeVisible();
    await shot(page, "h4-approvals");
    await page.getByRole("button", { name: /^Give them the shift/ }).click();
    await expect(page.getByText("Shift given to them.")).toBeVisible();
    const noteBox = page.locator("#leave details");
    await noteBox.locator("summary").click();
    await noteBox.getByLabel("Note for them (optional)").fill("Enjoy the wedding");
    await noteBox.getByRole("button", { name: /^Approve/ }).click();
    await expect(page.getByText("Approved. They have been told.")).toBeVisible();

    await page.goto(`/app/${slug}/rota?week=${week}`);
    const samRow = page.getByRole("row").filter({ hasText: "Sam Staff" });
    await expect(samRow.getByText("18:00–23:30")).toBeVisible();
    await page.goto(
      `/app/${slug}/rota?week=${new Date(new Date(`${week}T12:00:00Z`).getTime() + 7 * 864e5).toISOString().slice(0, 10)}`,
    );
    await expect(
      page.getByRole("row").filter({ hasText: "Sam Staff" }).getByText("Holiday"),
    ).toBeVisible();
  });

  await test.step("the team member sees the decisions", async () => {
    await phone.goto(`/app/${slug}/rota/me`);
    await expect(phone.getByText("18:00–23:30")).toBeVisible();
    await phone.goto(`/app/${slug}/requests`);
    await expect(phone.getByText("Manager's note: Enjoy the wedding")).toBeVisible();
  });

  await test.step("team members cannot edit the rota", async () => {
    await phone.goto(`/app/${slug}/rota?week=${week}`);
    await expect(phone.getByText("Add a shift").filter({ visible: true })).toHaveCount(0);
    await phone.goto(`/app/${slug}/rota/people`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  await test.step("owner copies the week forward and edits a shift", async () => {
    const following = new Date(new Date(`${week}T12:00:00Z`).getTime() + 7 * 864e5)
      .toISOString()
      .slice(0, 10);
    await page.goto(`/app/${slug}/rota?week=${following}`);
    // Build week → Copy last week: a preview, then unsaved changes to review and save.
    await page.getByRole("button", { name: "Build week" }).click();
    const build = page.getByRole("dialog", { name: "Build this week" });
    await build.getByRole("button", { name: /Copy last week/ }).click();
    await expect(build.getByRole("heading", { name: "3 changes to add" })).toBeVisible();
    await build.getByRole("button", { name: "Add 3 changes to the board" }).click();
    const saveBar = page.getByRole("region", { name: "Unsaved rota changes" });
    await saveBar.getByRole("button", { name: "Review and save" }).click();
    const review = page.getByRole("dialog", { name: "Review and save changes" });
    await expect(review.getByText(/No problems found|warning|check/).first()).toBeVisible();
    const reason = review.getByRole("textbox");
    for (let i = 0; i < (await reason.count()); i++)
      await reason.nth(i).fill("Agreed with the team");
    const confirm = review.getByRole("checkbox");
    if (await confirm.count()) await confirm.check();
    await review.getByRole("button", { name: "Save changes" }).click();
    await expect(saveBar).toBeHidden();
    const early = page
      .getByRole("table")
      .locator("[data-shift]")
      .filter({ hasText: "07:00–15:00" });
    await page.goto(`/app/${slug}/rota/shifts/${await early.first().getAttribute("data-shift")}`);
    await page.getByLabel("Start", { exact: true }).fill("08:00");
    await page.getByRole("button", { name: "Save shift" }).click();
    await expect(page.getByText("Shift saved.")).toBeVisible();
    await page.getByRole("button", { name: "Delete shift" }).click();
    await page.waitForURL(
      (url) => url.pathname.endsWith("/rota") && url.searchParams.get("week") === following,
    );
  });

  expect(consoleErrors).toEqual([]);
});
