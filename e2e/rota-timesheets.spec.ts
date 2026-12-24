import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Timesheets from the published rota: a manager adds last week's shift (moving
 * it by touch: a swipe scrolls, press and hold drags), publishes it
 * for someone who never clocked in, creates a timesheet from it, checks the
 * times, approves it and downloads the week. The download is recorded in the
 * audit log and shows on Reports. Creating it again changes nothing. Same
 * accounts as phase2.spec.ts.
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

const londonToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
const plusDays = (iso: string, n: number) =>
  new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
function mondayOf(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
/** A finger on the screen (Chromium touch events): optional hold, then a move and lift. */
async function touch(page: Page, from: Locator, to: Locator, holdMs: number) {
  const cdp = await page.context().newCDPSession(page);
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const end = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  if (holdMs) await page.waitForTimeout(holdMs);
  for (let i = 1; i <= 8; i++) {
    const p = {
      x: start.x + ((end.x - start.x) * i) / 8,
      y: start.y + ((end.y - start.y) * i) / 8,
    };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [p] });
  }
  if (holdMs) {
    await expect(page.getByRole("status").filter({ hasText: "Move shift" })).toBeVisible();
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

test("Timesheets from the published rota", async ({ browser }) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  // Last week's Tuesday: finished whatever day the test runs.
  const week = plusDays(mondayOf(londonToday()), -7);
  const wed = plusDays(week, 2);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const staffCtx = await browser.newContext();
  const phone = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("dialog", (d) => d.accept());

  const samRow = (): Locator =>
    page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Sam Staff/ }) });
  const saveBar = () => page.getByRole("region", { name: "Unsaved rota changes" });

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Timesheets");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    // Staff Management carries the Reports page where downloads are listed.
    await page.goto(`/app/${slug}/settings/modules`);
    for (const name of [/^Staff Management/, /^Time & Attendance/]) {
      const item = page.getByRole("listitem").filter({ hasText: name });
      const on = item.getByRole("button", { name: "Switch on" });
      if (await on.count()) {
        await on.click();
        await expect(page.getByText("Module switched on.").first()).toBeVisible();
      }
    }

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

  await test.step("owner adds last week's shift for Sam and moves it by touch", async () => {
    await page.goto(`/app/${slug}/rota?week=${week}`);
    const cell = (i: number) => samRow().locator("td[data-cell]").nth(i);
    await cell(1).hover();
    await page.getByRole("button", { name: /^Add a shift for Sam Staff on Tue/ }).click();
    const menu = page.getByRole("dialog");
    await menu.getByLabel("Start").fill("09:00");
    await menu.getByLabel("End").fill("13:00");
    await menu.getByRole("button", { name: "Add shift" }).click();
    const chip = () => samRow().locator(".rota-chip", { hasText: "09:00–13:00" });
    await expect(cell(1).locator(".rota-chip")).toHaveCount(1);

    // A quick swipe is a scroll, not a drag: the shift stays on Tuesday.
    await touch(page, chip(), cell(2), 0);
    await expect(cell(1).locator(".rota-chip")).toHaveCount(1);
    await expect(saveBar()).toContainText("1 unsaved change");

    // Press and hold, then drag: the shift moves to Wednesday.
    await touch(page, chip(), cell(2), 700);
    await expect(cell(2).locator(".rota-chip")).toHaveCount(1);
    await expect(cell(1).locator(".rota-chip")).toHaveCount(0);
  });

  await test.step("owner saves and publishes the shift", async () => {
    await saveBar().getByRole("button", { name: "Review and save" }).click();
    const review = page.getByRole("dialog", { name: "Review and save changes" });
    const confirm = review.getByRole("checkbox");
    if (await confirm.count()) await confirm.check();
    await review.getByRole("button", { name: "Save changes" }).click();
    await expect(saveBar()).toBeHidden();
    await page.getByRole("button", { name: "Publish rota" }).click();
    const publish = page.getByRole("dialog", { name: "Publish this week" });
    await publish.getByRole("checkbox").check();
    await publish.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Published", { exact: true })).toBeVisible();
  });

  await test.step("owner creates the timesheet from the rota and checks it", async () => {
    await page.goto(`/app/${slug}/rota/timesheets?week=${week}`);
    const card = page.locator("#from-rota");
    await expect(card.getByText("1 finished shift has no time recorded")).toBeVisible();
    const tick = card.getByRole("checkbox", { name: /Sam Staff/ });
    await expect(tick).toBeChecked();
    await expect(card.getByText(new RegExp(`${ddmmyyyy(wed)} 09:00–13:00`))).toBeVisible();
    await shot(page, "g5-from-rota");
    await card.getByRole("button", { name: "Create timesheets for the ticked shifts" }).click();
    await expect(page.getByText(/1 timesheet created from the rota/)).toBeVisible();

    // Done once: the shift now has time recorded and is not offered again.
    await page.reload();
    await expect(card.getByText(/1 finished shift already has time recorded/)).toBeVisible();
    await expect(card.getByRole("checkbox")).toHaveCount(0);

    await page.getByRole("button", { name: "Approve 1 entry" }).click();
    await expect(page.getByText("1 entry approved.")).toBeVisible();
    await shot(page, "g5-approved");
  });

  await test.step("the download has the rota times and is recorded", async () => {
    const csv = await page.request.get(`/app/${slug}/rota/timesheets/export?week=${week}`);
    expect(csv.status()).toBe(200);
    const text = await csv.text();
    const line = text.split(/\r?\n/).find((l) => l.includes("Sam Staff")) ?? "";
    expect(line).toContain(ddmmyyyy(wed));
    // Rota start/end and clock in/out are the published times; the rota's
    // 30-minute break is kept, so 3.5 paid hours, marked as from the rota.
    expect(line).toContain(",09:00,13:00,09:00,13:00,30,3.5,Approved,");
    expect(line).toContain("From the published rota");

    await page.goto(`/app/${slug}/staff/reports?report=downloads&from=${week}&to=${londonToday()}`);
    await expect(page.getByText(/downloaded timesheets · week of/).first()).toBeVisible();
    await expect(page.getByText(/CSV, 1 row/).first()).toBeVisible();
    await shot(page, "g5-downloads");
  });

  await test.step("a team member cannot create timesheets or download them", async () => {
    const res = await phone.request.get(`/app/${slug}/rota/timesheets/export?week=${week}`);
    expect(res.status()).toBe(404);
  });

  expect(consoleErrors).toEqual([]);
});
