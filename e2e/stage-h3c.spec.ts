import { expect, type Page } from "@playwright/test";
import { openAddShift } from "./support/rota";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Stage H3c: availability approval with dates, the staffing chart, totals and
 * sorting, the two-week and month views, workforce reports and opt-in birthdays
 * on the overview. Same accounts as phase2.spec.ts.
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
function nextMonday() {
  const d = new Date(`${londonToday()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function addShift(page: Page, o: { dayIndex: number; start: string; end: string }) {
  await openAddShift(page);
  const who = page.getByLabel("Who");
  const option = who.locator("option").filter({ hasText: "Sam Staff" }).first();
  await who.selectOption((await option.getAttribute("value")) ?? "");
  await page.getByLabel("Day", { exact: true }).selectOption({ index: o.dayIndex });
  await page.getByLabel("Start", { exact: true }).fill(o.start);
  await page.getByLabel("Finish").fill(o.end);
  const add = page.getByRole("button", { name: "Add shift" });
  await add.click();
  await expect(page.getByText(/Shift added/).last()).toBeVisible();
  await expect(add).toBeEnabled();
}

test("Stage H3c: availability approval, rota views, workforce reports and birthdays", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const week = nextMonday();
  const today = londonToday();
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

  await test.step("owner creates a workspace with staff and clocking, and invites Sam", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Reports Bistro");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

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

  await test.step("owner asks for availability approval and sets a Wednesday staffing level", async () => {
    await page.goto(`/app/${slug}/rota/planning?tab=levels&new=1`);
    // The staffing level form's day (opening hours below also list the days).
    await page.getByText("Wed", { exact: true }).first().click();
    await page.locator("#req-start").fill("12:00");
    await page.locator("#req-end").fill("14:00");
    await page.getByLabel("People needed").fill("2");
    await page.getByRole("button", { name: "Add staffing level" }).click();
    await expect(page.getByText("Staffing level saved.")).toBeVisible();
    await page.goto(`/app/${slug}/rota/planning?tab=settings`);
    await page.getByText("Availability needs a manager's approval").click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Rota settings saved.")).toBeVisible();
  });

  await test.step("Sam adds dated availability; it waits for approval", async () => {
    await phone.goto(`/app/${slug}/requests?new=unavailability`);
    await phone.getByText("Every week", { exact: true }).click();
    await phone.locator("#un-day").selectOption({ label: "Thu" });
    await phone.locator("#un-from").fill(today);
    await phone.locator("#un-to").fill(plusDays(today, 60));
    await phone.getByText("Some hours", { exact: true }).click();
    await phone.locator("#un-start").fill("09:00");
    await phone.locator("#un-end").fill("12:00");
    await phone.getByRole("button", { name: "Send", exact: true }).click();
    await expect(phone.getByText("Sent to your manager for approval.")).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Waiting for a decision" })).toBeVisible();
    await expect(phone.getByText(new RegExp(`^Every .+ from ${ddmmyyyy(today)} to`))).toBeVisible();
  });

  await test.step("owner approves it from Approvals", async () => {
    await page.goto(`/app/${slug}/approvals`);
    const wait = page
      .locator("#availability")
      .getByRole("listitem")
      .filter({ hasText: "Sam Staff" });
    await expect(wait.getByText(/Thu 09:00–12:00/)).toBeVisible();
    await expect(page.getByText(`Dates: ${ddmmyyyy(today)} to`)).toBeVisible();
    await page.getByRole("button", { name: "Approve selected" }).click();
    await expect(page.getByText("1 entry approved.")).toBeVisible();
    await phone.goto(`/app/${slug}/requests`);
    await expect(phone.getByRole("heading", { name: "Waiting for a decision" })).toHaveCount(0);
  });

  await test.step("week totals, sorting, the staffing chart and longer views", async () => {
    await page.goto(`/app/${slug}/rota?week=${week}`);
    await addShift(page, { dayIndex: 2, start: "09:00", end: "13:00" });
    await addShift(page, { dayIndex: 4, start: "17:00", end: "23:00" });
    const totals = page.getByLabel("Stats and tools");
    // The panel starts closed; open it.
    await page.getByRole("button", { name: "Totals and filters" }).click();
    await expect(totals.getByText("Rota hours")).toBeVisible();
    await expect(page.getByText("Draft: not published yet")).toBeVisible();
    await page
      .getByRole("main")
      .locator("summary")
      .filter({ hasText: /^More$/ })
      .click();
    await page.locator("#rota-sort").selectOption("hours");
    await page.waitForURL(/sort=hours/);
    await shot(page, "h3c-week-totals");

    await page.goto(`/app/${slug}/rota?week=${week}&view=day&day=${plusDays(week, 2)}`);
    await expect(page.getByText("Staffing through the day")).toBeVisible();
    await expect(page.getByText("Short of the staffing level in 2 hours.")).toBeVisible();
    await page.getByText("Show as a table").click();
    await expect(page.getByText(/· 1 short/)).toBeVisible();
    await shot(page, "h3c-staffing-chart");

    await page.goto(`/app/${slug}/rota?week=${week}`);
    await page.getByRole("link", { name: "2 weeks" }).click();
    await expect(page.getByRole("heading", { name: /^Two weeks:/ })).toBeVisible();
    const sam = page.getByRole("row").filter({ hasText: "Sam Staff" });
    await expect(sam.getByText("09:00")).toBeVisible();
    await expect(sam.getByText("17:00")).toBeVisible();
    await page.getByRole("link", { name: "Show the month" }).click();
    await expect(page.getByRole("heading", { name: /^Month:/ })).toBeVisible();
    await shot(page, "h3c-range");
  });

  await test.step("workforce reports: fair-use attendance, leave, qualifications, joiners", async () => {
    await page.goto(`/app/${slug}/staff/reports`);
    await expect(page.getByRole("heading", { name: "Workforce reports" })).toBeVisible();
    await expect(page.getByText("Use with care")).toBeVisible();
    await expect(page.getByText(/Taventra Hub does not make decisions about anyone/)).toBeVisible();
    // One report at a time, from the "Report" list.
    const report = (key: string) => page.goto(`/app/${slug}/staff/reports?report=${key}`);
    await report("overtime");
    await expect(page.getByRole("heading", { name: "Overtime" })).toBeVisible();
    await report("rotaChanges");
    await expect(page.getByRole("heading", { name: "Rota changes" })).toBeVisible();
    await expect(page.getByText(/added a shift/).first()).toBeVisible();
    await report("leave");
    await expect(page.getByRole("heading", { name: "Leave balances" })).toBeVisible();
    await report("qualifications");
    await expect(page.getByText(/people have no certificates recorded/)).toBeVisible();
    await report("joiners");
    await expect(page.getByText("Joined (2)")).toBeVisible();
    await shot(page, "h3c-reports");
  });

  await test.step("staff cannot open the reports", async () => {
    // The workspace layout streams, so notFound() shows the 404 page inside a 200 response.
    await phone.goto(`/app/${slug}/staff/reports`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Workforce reports" })).toHaveCount(0);
  });

  await test.step("Sam shares a birthday; it shows on the overview and can be removed", async () => {
    await phone.goto(`/app/${slug}/me`);
    await phone.locator("#bd-day").selectOption(String(Number(today.slice(8, 10))));
    await phone.locator("#bd-month").selectOption(String(Number(today.slice(5, 7))));
    await phone.getByRole("button", { name: "Share" }).click();
    await expect(phone.getByText("Birthday shared.")).toBeVisible();
    // Birthdays are in "More for today", which a person adds to Home through Customise.
    await page.goto(`/app/${slug}`);
    await page.getByRole("button", { name: "Customise" }).click();
    await page.getByRole("button", { name: "Add More for today" }).click();
    await page.getByRole("button", { name: "Save layout" }).click();
    await expect(page.getByText("Layout saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Birthdays coming up" })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: /^Sam StaffToday$/ })).toBeVisible();
    await expect(page.getByText("Clocked in today")).toBeVisible();
    await shot(page, "h3c-overview");
    await phone.getByRole("button", { name: "Stop sharing" }).click();
    await expect(phone.getByText("Birthday removed.")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Birthdays coming up")).toHaveCount(0);
  });

  expect(consoleErrors.filter((e) => !/favicon|service worker|push/i.test(e))).toEqual([]);
  await ownerCtx.close();
  await staffCtx.close();
});
