import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./support/test";

/** Opens the rota's More menu (views, this week's actions, downloads). */
const openMore = (page: Page) =>
  page
    .locator("summary")
    .filter({ hasText: /^More$/ })
    .click();
import { grantAllModules } from "./support/grant-modules";

/**
 * The rota board: edits are drafts until saved. Proves that a normal drag
 * moves a shift, Shift-drag copies it and keeps the source, Discard restores
 * the saved rota, saving applies only the reviewed changes, changes to a
 * published shift need confirmation and stay unannounced to staff until
 * published, and reverting undoes unpublished edits. Also checks the
 * dashboard's "Who's working today" statuses. Same accounts as phase2.spec.ts.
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

const londonToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
const plusDays = (iso: string, n: number) =>
  new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
function mondayOf(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const dayIndex = (iso: string) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;

/** Drags with the mouse from one element to another, optionally holding Shift. */
async function drag(page: Page, from: Locator, to: Locator, copy = false) {
  // The mouse only acts inside the viewport: since the redesign the grid starts lower on the
  // page, so bring the row into view before reading positions. A save leaves a notice at the
  // bottom of the screen for 8 s; close it, as a person would, so the drop lands on the cell.
  const dismiss = page.getByRole("status").getByRole("button", { name: "Dismiss" });
  while (await dismiss.count()) await dismiss.first().click();
  await from.scrollIntoViewIfNeeded();
  await to.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 3, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 3 + 20, a.y + a.height / 2 + 5, { steps: 4 });
  if (copy) await page.keyboard.down("Shift");
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 6, { steps: 10 });
  await expect(
    page.getByRole("status").filter({ hasText: copy ? "Copy shift" : "Move shift" }),
  ).toBeVisible();
  await page.mouse.up();
  if (copy) await page.keyboard.up("Shift");
}

test("Rota board: drafts, drag to move or copy, save, publish and revert", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const today = londonToday();
  const next = plusDays(mondayOf(today), 7);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const staffCtx = await browser.newContext();
  const phone = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("dialog", (d) => d.accept());

  const samRow = () =>
    page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Sam Staff/ }) });
  const cellOf = (row: Locator, date: string) => row.locator("td[data-cell]").nth(dayIndex(date));
  const chips = (loc: Locator) => loc.getByRole("button", { name: /^10:00–18:00/ });
  const saveBar = () => page.getByRole("region", { name: "Unsaved rota changes" });
  const reviewAndSave = async () => {
    await saveBar().getByRole("button", { name: "Review and save" }).click();
    const dialog = page.getByRole("dialog", { name: "Review and save changes" });
    await expect(dialog.getByText(/No problems found|warning|check/).first()).toBeVisible();
    const confirm = dialog.getByRole("checkbox");
    if (await confirm.count()) await confirm.check();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden();
    await expect(saveBar()).toBeHidden();
  };

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Rota Board");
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

  await test.step("a shift added from an empty cell is a draft until saved", async () => {
    await page.goto(`/app/${slug}/rota?week=${next}`);
    await cellOf(samRow(), next).hover();
    await page.getByRole("button", { name: /^Add a shift for Sam Staff on Mon/ }).click();
    const menu = page.getByRole("dialog");
    await menu.getByLabel("Start").fill("10:00");
    await menu.getByLabel("End").fill("18:00");
    await menu.getByRole("button", { name: "Add shift" }).click();
    await expect(saveBar()).toContainText("1 unsaved change");
    // The box shows the time only; its state is in its name (FINAL-rota board).
    await expect(cellOf(samRow(), next).getByRole("button", { name: /Unsaved/ })).toBeVisible();
    // Discard restores the saved (empty) rota.
    await saveBar().getByRole("button", { name: "Discard" }).click();
    await expect(cellOf(samRow(), next).getByText(/10:00–18:00/)).toHaveCount(0);
    await expect(saveBar()).toBeHidden();
    // Add it again and save.
    await cellOf(samRow(), next).hover();
    await page.getByRole("button", { name: /^Add a shift for Sam Staff on Mon/ }).click();
    await page.getByRole("dialog").getByLabel("Start").fill("10:00");
    await page.getByRole("dialog").getByLabel("End").fill("18:00");
    await page.getByRole("dialog").getByRole("button", { name: "Add shift" }).click();
    await reviewAndSave();
    await expect(chips(cellOf(samRow(), next))).toHaveCount(1);
    await expect(cellOf(samRow(), next).getByRole("button", { name: /Draft/ })).toBeVisible();
  });

  await test.step("a normal drag moves the shift; Discard puts it back", async () => {
    const wed = plusDays(next, 2);
    await drag(page, chips(cellOf(samRow(), next)), cellOf(samRow(), wed));
    await expect(chips(cellOf(samRow(), next))).toHaveCount(0);
    await expect(cellOf(samRow(), wed).getByText(/10:00–18:00/)).toHaveCount(1);
    await expect(saveBar()).toContainText("1 unsaved change");
    await saveBar().getByRole("button", { name: "Discard" }).click();
    await expect(chips(cellOf(samRow(), next))).toHaveCount(1);
    await expect(cellOf(samRow(), wed).getByText(/10:00–18:00/)).toHaveCount(0);
  });

  await test.step("Shift-drag copies and keeps the source; saving applies only that change", async () => {
    const tue = plusDays(next, 1);
    // The Open shifts row shows only when there are open shifts (FINAL-rota board), so copy
    // to Sam's own Tuesday.
    await drag(page, chips(cellOf(samRow(), next)), cellOf(samRow(), tue), true);
    await expect(chips(cellOf(samRow(), next))).toHaveCount(1);
    await expect(cellOf(samRow(), tue).getByText(/10:00–18:00/)).toHaveCount(1);
    await expect(saveBar()).toContainText("1 unsaved change");
    await expect(saveBar()).toContainText("1 new, 0 changed, 0 removed");
    await reviewAndSave();
    await page.reload();
    await expect(chips(cellOf(samRow(), next))).toHaveCount(1);
    await expect(chips(cellOf(samRow(), tue))).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^10:00–18:00/ })).toHaveCount(2);
  });

  await test.step("publish, then a change to a published shift needs confirmation and stays unannounced", async () => {
    await page.getByRole("button", { name: "Publish rota" }).click();
    const dialog = page.getByRole("dialog", { name: "Publish this week" });
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Published", { exact: true })).toBeVisible();

    // Move Sam's shift to Thursday with the shift menu (the keyboard and touch way).
    const thu = plusDays(next, 3);
    await cellOf(samRow(), next)
      .getByRole("button", { name: /^10:00–18:00/ })
      .click();
    const menu = page.getByRole("dialog");
    await menu.getByLabel("Day", { exact: true }).selectOption({ index: 3 });
    await menu.getByRole("button", { name: "Move", exact: true }).click();
    await saveBar().getByRole("button", { name: "Review and save" }).click();
    const review = page.getByRole("dialog", { name: "Review and save changes" });
    await expect(review.getByText(/1 published shift changes/)).toBeVisible();
    await expect(review.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Save changes" }).click();
    await expect(saveBar()).toBeHidden();
    await expect(cellOf(samRow(), thu).getByRole("button", { name: /Changed/ })).toBeVisible();
    await expect(page.getByText("Changed since published").first()).toBeVisible();

    // Sam still sees Monday until the change is published.
    await phone.goto(`/app/${slug}/rota/me`);
    const monLabel = `Mon ${next.slice(8, 10)}/${next.slice(5, 7)}`;
    await expect(phone.getByText(monLabel).first()).toBeVisible();
  });

  await test.step("revert unpublished edits puts the published version back", async () => {
    await openMore(page);
    await page.getByRole("button", { name: "Revert unpublished edits" }).click();
    await expect(chips(cellOf(samRow(), next))).toHaveCount(1);
    await expect(
      cellOf(samRow(), plusDays(next, 3)).getByRole("button", { name: /Changed/ }),
    ).toHaveCount(0);
    await page.goto(`/app/${slug}/rota/history?week=${next}`);
    await expect(page.getByRole("cell", { name: /^(Reverted|Changed)/ }).first()).toBeVisible();
    await page.getByRole("link", { name: /^Publications/ }).click();
    await expect(page.getByText(/2 new, 0 changed, 0 removed/)).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/rota-history.png`, fullPage: true });
  });

  await test.step("spotlight, stats view and grouping", async () => {
    await page.goto(`/app/${slug}/rota?week=${next}`);
    await page.getByLabel("Spotlight").selectOption({ label: "Sam Staff" });
    await expect(page.getByRole("status").filter({ hasText: /highlighted/ })).toBeVisible();
    await page.getByRole("button", { name: "Stats", exact: true }).click();
    const stats = page.getByRole("table", { name: "Hours and shifts per person this week" });
    await expect(stats.getByRole("rowheader", { name: /Sam Staff/ })).toBeVisible();
    await page.getByRole("button", { name: "Grid", exact: true }).click();
    await page.goto(`/app/${slug}/rota?week=${next}&group=shiftGroup`);
    await expect(samRow()).toBeVisible();
  });

  await test.step("week plan budget, then locking the week stops changes until unlocked", async () => {
    await page.goto(`/app/${slug}/rota/week-plan?week=${next}`);
    await page.getByLabel("Hours budget").fill("120");
    await page
      .getByLabel(/^Expected covers on /)
      .first()
      .fill("80");
    await page.getByRole("button", { name: "Save week plan" }).click();
    await expect(page.getByText("Week plan saved.")).toBeVisible();
    await page.goto(`/app/${slug}/rota?week=${next}`);
    // The day heading shows the day only; the forecast is in its title (FINAL-rota board).
    await expect(page.locator('thead th[title*="Forecast 80 covers"]')).toHaveCount(1);
    await openMore(page);
    await page.getByRole("button", { name: "Lock week" }).click();
    // The lock shows as a small "Locked" button beside the week line; it opens the full notice.
    await page
      .locator("summary")
      .filter({ hasText: /^Locked$/ })
      .click();
    await expect(
      page.getByText("This week is locked, so it cannot be changed.", { exact: false }),
    ).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/rota-locked.png` });
    await openMore(page);
    await page.getByRole("button", { name: "Unlock week" }).click();
    await expect(page.getByText("This week is locked", { exact: false })).toHaveCount(0);
    await openMore(page);
    await expect(page.getByRole("button", { name: "Lock week" })).toBeVisible();
  });

  await test.step("Build week: regular shifts, copy last week and a spreadsheet import, as unsaved changes", async () => {
    const after = plusDays(next, 7);
    const uk = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
    await page.goto(`/app/${slug}/rota/people`);
    await page.getByRole("link", { name: /^Edit.*Sam Staff/ }).click();
    await page.waitForURL(/person=/);
    const regular = page.getByRole("region", { name: "Regular shifts for Sam Staff" });
    await regular.getByText("Add a regular shift").click();
    await regular.getByLabel("Day", { exact: true }).selectOption({ label: "Wed" });
    await regular.getByLabel("Start", { exact: true }).fill("07:00");
    await regular.getByLabel("End", { exact: true }).fill("11:00");
    await regular.getByLabel("Starting the week of").fill(after);
    await regular.getByRole("button", { name: "Add regular shift" }).click();
    await expect(regular.getByText("07:00–11:00")).toBeVisible();

    await page.goto(`/app/${slug}/rota?week=${after}`);
    const build = page.getByRole("dialog", { name: "Build this week" });
    await page.getByRole("button", { name: "Build week" }).click();
    await build.getByRole("button", { name: /Regular schedules/ }).click();
    await expect(build.getByText("1 change to add")).toBeVisible();
    await build.getByRole("button", { name: "Add 1 change to the board" }).click();
    await expect(build).toBeHidden();
    await expect(cellOf(samRow(), plusDays(after, 2)).getByText("07:00–11:00")).toBeVisible();
    await expect(saveBar()).toBeVisible();

    await page.getByRole("button", { name: "Build week" }).click();
    await build.getByRole("button", { name: /Copy last week/ }).click();
    await expect(build.getByText(/changes? to add/)).toBeVisible();
    await build.getByRole("button", { name: /^Add \d+ changes? to the board/ }).click();
    await expect(build).toBeHidden();

    await page.getByRole("button", { name: "Build week" }).click();
    const sunday = plusDays(after, 6);
    await build.getByLabel("Import from a spreadsheet").setInputFiles({
      name: "rota.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        `Date,Person,Start,End\n${uk(sunday)},Sam Staff,12:00,16:00\n${uk(sunday)},Nobody Here,12:00,16:00\n`,
      ),
    });
    await build.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(build.getByText("1 change to add")).toBeVisible();
    await expect(build.getByText(/Row 3: nobody called "Nobody Here"/)).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/rota-build.png` });
    await build.getByRole("button", { name: "Add 1 change to the board" }).click();
    await expect(cellOf(samRow(), sunday).getByText("12:00–16:00").first()).toBeVisible();
    await reviewAndSave();
    await expect(cellOf(samRow(), sunday).getByText("12:00–16:00").first()).toBeVisible();

    const xlsx = await page.request.get(`/app/${slug}/rota/export?week=${after}&format=xlsx`);
    expect(xlsx.status()).toBe(200);
    expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
  });

  await test.step("today: a published shift shows on the dashboard, then same-day leave", async () => {
    await page.goto(`/app/${slug}/rota`);
    const todayCell = cellOf(samRow(), today);
    await todayCell.hover();
    await todayCell.getByRole("button", { name: /^Add a shift for Sam Staff/ }).click();
    // A shift around now (at most 16 hours), so Sam counts as working today.
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(new Date()),
    );
    const from = Math.max(0, Math.min(hour - 2, 9));
    const pad = (n: number) => String(n).padStart(2, "0");
    await page
      .getByRole("dialog")
      .getByLabel("Start")
      .fill(`${pad(from)}:05`);
    await page
      .getByRole("dialog")
      .getByLabel("End")
      .fill(from + 14 >= 24 ? "23:55" : `${pad(from + 14)}:55`);
    await page.getByRole("dialog").getByRole("button", { name: "Add shift" }).click();
    await reviewAndSave();
    await page.getByRole("button", { name: "Publish rota" }).click();
    const dialog = page.getByRole("dialog", { name: "Publish this week" });
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("button", { name: "All published" })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/rota-board.png` });

    await page.goto(`/app/${slug}`);
    // Home names who is on; the full list with each person's state is on the rota's Today page.
    await expect(page.getByRole("heading", { name: "On shift" })).toBeVisible();
    await expect(page.getByRole("main").getByText("Sam Staff").first()).toBeVisible();
    await page.goto(`/app/${slug}/rota/today`);
    const row = page.locator("[data-status]").filter({ hasText: "Sam Staff" });
    await expect(row).toHaveAttribute("data-status", /working|notIn/);

    await page.goto(`/app/${slug}/rota`);
    await todayCell.getByRole("button", { name: /^Options for Sam Staff/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Record leave from this day" })
      .click();
    // Step 1: who, when, type and duration (the person and day come from the cell).
    const leave = page.getByRole("dialog", { name: "Leave details" });
    await expect(leave.getByLabel("Who is taking leave?")).toHaveValue(/.+/);
    await leave.getByPlaceholder("Search leave types").fill("holi");
    await leave.getByRole("radio", { name: /Holiday leave/ }).check();
    await expect(leave.getByRole("radio", { name: /TOIL/ })).toHaveCount(0);
    await leave.getByRole("radio", { name: "Full day" }).check();
    await leave.getByRole("button", { name: "Next" }).click();
    // Step 2: the overlapping shift, what to do with it, balance, approved or pending.
    const review = page.getByRole("dialog", { name: "Review and submit" });
    await expect(review.getByText("The leave overlaps 1 shift")).toBeVisible();
    await expect(review.getByText("Holiday entitlement")).toBeVisible();
    await review.getByRole("radio", { name: /Keep on the rota/ }).check();
    await review.getByRole("radio", { name: "Approved" }).check();
    // Shown only when the person said they cannot work then or colleagues are already off.
    const confirm = review.getByRole("checkbox", {
      name: "I have checked this and want to record the leave anyway",
    });
    if (await confirm.isVisible()) await confirm.check();
    if (shots) await page.screenshot({ path: `${shots}/leave-window.png` });
    await review.getByRole("button", { name: "Submit" }).click();
    await expect(page.getByText("Leave recorded.")).toBeVisible();
    await expect(
      todayCell.getByRole("button", { name: /^Holiday leave: Sam Staff/ }),
    ).toBeVisible();

    await page.goto(`/app/${slug}/rota/today`);
    await expect(row).toHaveAttribute("data-status", "leave");
    if (shots) await page.screenshot({ path: `${shots}/dashboard-working-today.png` });

    // The leave can be deleted from the rota again (the confirm is accepted above).
    await page.goto(`/app/${slug}/rota`);
    await todayCell.getByRole("button", { name: /^Holiday leave: Sam Staff/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete leave" }).click();
    await expect(page.getByText("Leave deleted. The person has been told.")).toBeVisible();
    await expect(todayCell.getByRole("button", { name: /^Holiday leave: Sam Staff/ })).toHaveCount(
      0,
    );
  });

  expect(consoleErrors.filter((e) => !/favicon|Failed to load resource/.test(e))).toEqual([]);
  await staffCtx.close();
  await ctx.close();
});
