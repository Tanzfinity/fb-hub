import { expect, type Page } from "@playwright/test";
import { openAddShift } from "./support/rota";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Stage H1b: rota planning. Staffing levels and cover, filling open shifts,
 * templates, suggestions, drag and drop, CSV, leave balance and shift swaps.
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

const plusDays = (iso: string, n: number) =>
  new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
function nextMonday() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

async function addShift(
  page: Page,
  opts: { who: RegExp | string; dayIndex: number; start: string; end: string; role?: string },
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
  await expect(page.getByText(/Shift added/).last()).toBeVisible();
  await expect(add).toBeEnabled();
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

test("Stage H1b: rota planning, templates, swaps and leave balance", async ({ browser }) => {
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
    await page.getByLabel("Business or group name").fill("E2E Planning Bar");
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

  await test.step("owner sets a staffing level and turns off swap approval", async () => {
    await page.goto(`/app/${slug}/rota/planning?tab=levels&new=1`);
    await expect(page.getByRole("heading", { name: "Rota settings" })).toBeVisible();
    // The staffing level form's day (opening hours below also list the days).
    await page.getByText("Fri", { exact: true }).first().click();
    await page.locator("#req-start").fill("18:00");
    await page.locator("#req-end").fill("22:00");
    await page.getByLabel("People needed").fill("2");
    await page.getByRole("button", { name: "Add staffing level" }).click();
    await expect(page.getByText("Staffing level saved.")).toBeVisible();
    await expect(page.getByText(/2 people · anyone/)).toBeVisible();

    await page.goto(`/app/${slug}/rota/planning?tab=settings`);
    await page.getByText("Shift swaps need a manager's approval").click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Rota settings saved.")).toBeVisible();
  });

  await test.step("owner plans the week: cover, suggestions and Build week for open shifts", async () => {
    await page.goto(`/app/${slug}/rota?week=${week}`);
    await addShift(page, { who: "Sam Staff", dayIndex: 0, start: "09:00", end: "17:00" });
    await addShift(page, {
      who: "Open shift",
      dayIndex: 4,
      start: "17:00",
      end: "23:00",
      role: "Bar",
    });
    const grid = page.getByRole("table");
    // The cover row shows with "Totals and filters" open.
    await page.getByRole("button", { name: "Totals and filters" }).click();
    const staffing = grid.getByRole("row").filter({ hasText: "Staffing" });
    await expect(staffing.getByText("0/2 people")).toBeVisible();

    // The who's-free picker: Sam already works on Monday.
    await page.getByLabel("Day", { exact: true }).selectOption({ index: 0 });
    await expect(
      page.getByLabel("Who").locator("option", { hasText: /Sam Staff — Working 09:00–17:00/ }),
    ).toHaveCount(1);

    const openShift = grid.locator("[data-shift]").filter({ hasText: "17:00–23:00" }).first();
    await page.goto(`/app/${slug}/rota/shifts/${await openShift.getAttribute("data-shift")}`);
    await expect(page.getByRole("heading", { name: "Who could take this shift" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Give to Sam Staff" })).toBeVisible();
    await shot(page, "hb1-suggestions");
    await page.goto(`/app/${slug}/rota?week=${week}`);

    // Build week suggests a person for the open shift; it is saved after review.
    await page.getByRole("button", { name: "Build week" }).click();
    const build = page.getByRole("dialog", { name: "Build this week" });
    await build.getByRole("button", { name: /Suggest people for open shifts/ }).click();
    await expect(build.getByRole("heading", { name: "1 change to add" })).toBeVisible();
    await build.getByRole("button", { name: "Add 1 change to the board" }).click();
    const saveBar = page.getByRole("region", { name: "Unsaved rota changes" });
    await saveBar.getByRole("button", { name: "Review and save" }).click();
    const review = page.getByRole("dialog", { name: "Review and save changes" });
    await expect(review.getByText(/No problems found|warning|check/).first()).toBeVisible();
    const confirm = review.getByRole("checkbox");
    if (await confirm.count()) await confirm.check();
    await review.getByRole("button", { name: "Save changes" }).click();
    await expect(saveBar).toBeHidden();
    await expect(staffing.getByText("1/2 people")).toBeVisible();
    await shot(page, "hb2-cover");
  });

  await test.step("drag a shift to another day, and download the week", async () => {
    const grid = page.getByRole("table");
    const sam = grid.getByRole("row").filter({ hasText: "Sam Staff" });
    const chip = sam.getByRole("button", { name: /09:00–17:00/ });
    await chip.dragTo(sam.getByRole("cell").nth(2)); // Wednesday
    // A drag is an unsaved change until it is reviewed and saved.
    const saveBar = page.getByRole("region", { name: "Unsaved rota changes" });
    await saveBar.getByRole("button", { name: "Review and save" }).click();
    const review = page.getByRole("dialog", { name: "Review and save changes" });
    await expect(review.getByText(/No problems found|warning|check/).first()).toBeVisible();
    const confirm = review.getByRole("checkbox");
    if (await confirm.count()) await confirm.check();
    await review.getByRole("button", { name: "Save changes" }).click();
    await expect(saveBar).toBeHidden();
    await expect(sam.getByRole("cell").nth(2).getByText("09:00–17:00").first()).toBeVisible();

    const csv = await page.request.get(`/app/${slug}/rota/export?week=${week}`);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("Date,Person,Start,Finish");
  });

  await test.step("save the week as a template and use it the following week", async () => {
    await page.getByRole("link", { name: "Templates", exact: true }).click();
    await page.getByLabel("Save this week as a template").fill("Standard week");
    await page.getByRole("button", { name: "Save template" }).click();
    await expect(page.getByText(/Template saved with 2 shifts/)).toBeVisible();
    await publishWeek(page);

    // Using a template goes through Build week: a preview, then unsaved changes.
    await page.goto(`/app/${slug}/rota?week=${plusDays(week, 7)}`);
    await page.getByRole("button", { name: "Build week" }).click();
    const build = page.getByRole("dialog", { name: "Build this week" });
    await build.getByLabel("Use a template").selectOption({ label: "Standard week" });
    await build.getByRole("button", { name: "Preview template" }).click();
    await expect(build.getByRole("heading", { name: "2 changes to add" })).toBeVisible();
    await build.getByRole("button", { name: "Add 2 changes to the board" }).click();
    const saveBar = page.getByRole("region", { name: "Unsaved rota changes" });
    await expect(saveBar).toContainText("2 unsaved changes");
    await saveBar.getByRole("button", { name: "Review and save" }).click();
    const review = page.getByRole("dialog", { name: "Review and save changes" });
    const confirm = review.getByRole("checkbox");
    if (await confirm.count()) await confirm.check();
    await review.getByRole("button", { name: "Save changes" }).click();
    await expect(saveBar).toBeHidden();
  });

  await test.step("the team member sees their leave balance and offers a shift", async () => {
    await phone.goto(`/app/${slug}/rota/me`);
    // Leave by contract (09/12/2026): the balance is in hours, with days where the normal
    // day is known. With nothing booked, the days left match the allowance sentence exactly.
    const balance = phone.getByRole("heading", { name: "Holiday and unavailability" });
    await expect(balance).toBeVisible();
    await expect(phone.getByText("Left", { exact: true })).toBeVisible();
    const sentence = phone.getByText(/hours \([\d.]+ days\) from /);
    await expect(sentence).toBeVisible();
    const allowanceDays = (await sentence.textContent())!.match(/\(([\d.]+) days\)/)![1];
    const leftDays = phone.locator("dt", { hasText: "Left" }).locator("~ dd").nth(1);
    await expect(leftDays).toHaveText(`${allowanceDays} days`);
    await phone
      .getByText("Can't make it? Offer this shift")
      .filter({ visible: true })
      .first()
      .click();
    await phone.getByLabel("Note (optional)").first().fill("Dentist");
    await phone.getByRole("button", { name: "Offer shift" }).first().click();
    await expect(phone.getByText(/Shift offered/)).toBeVisible();
    await expect(phone.getByText("Offered to colleagues")).toBeVisible();
    await shot(phone, "hb3-offer");
  });

  await test.step("the owner picks it up straight away (approval is off)", async () => {
    await page.goto(`/app/${slug}/rota/me`);
    await expect(page.getByRole("heading", { name: "Shifts you could pick up" })).toBeVisible();
    await page.getByRole("button", { name: "Take this shift" }).click();
    await expect(page.getByText("The shift is yours.")).toBeVisible();
    await page.goto(`/app/${slug}`);
    await expect(page.getByRole("heading", { name: "On shift" })).toBeVisible();
  });

  expect(consoleErrors).toEqual([]);
});
