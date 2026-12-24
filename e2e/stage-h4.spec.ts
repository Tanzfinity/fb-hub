import { expect, test, type Page } from "@playwright/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Stage H4: a Department Manager plans only their own department's rota,
 * training shifts are marked and counted apart, and a manager can name someone
 * from their team on an open shift. Same accounts as phase2.spec.ts.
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

async function addShift(
  page: Page,
  o: {
    who: string;
    dayIndex: number;
    start: string;
    end: string;
    department?: string;
    training?: boolean;
  },
) {
  const panel = page.locator("details").filter({ hasText: "Add a shift" });
  await expect(panel).toBeVisible();
  if ((await panel.getAttribute("open")) === null)
    await page.getByText("Add a shift", { exact: true }).click();
  const who = page.getByLabel("Who");
  const option = who.locator("option").filter({ hasText: o.who }).first();
  await who.selectOption((await option.getAttribute("value")) ?? "");
  await page.getByLabel("Day", { exact: true }).selectOption({ index: o.dayIndex });
  await page.getByLabel("Start", { exact: true }).fill(o.start);
  await page.getByLabel("Finish").fill(o.end);
  if (o.department) await page.locator("#shift-department").selectOption({ label: o.department });
  if (o.training) await page.getByText("Training shift", { exact: true }).click();
  const add = page.getByRole("button", { name: "Add shift" });
  await add.click();
  await expect(page.getByText(/Shift added/).last()).toBeVisible();
  await expect(add).toBeEnabled();
}

test("Stage H4: department rota, training shifts and naming someone on an open shift", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const week = nextMonday();
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const samCtx = await browser.newContext();
  const sam = await samCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, sam])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("owner creates a workspace with Kitchen and Bar", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Department Rota");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    await page.goto(`/app/${slug}/settings/locations`);
    for (const [name, kind] of [
      ["Kitchen", "Kitchen"],
      ["Bar", "Bar"],
    ]) {
      await page.getByLabel("Department name").fill(name);
      await page.getByLabel("Department type").selectOption({ label: kind });
      await page.getByRole("button", { name: "Add department" }).click();
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    }
  });

  await test.step("Sam joins as Department Manager for the Kitchen only", async () => {
    await page.goto(`/app/${slug}/settings/people?new=person`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Department Manager" });
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();
    await signIn(sam, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await sam.waitForURL("**/invite/**");
    await sam.getByRole("button", { name: "Accept invitation" }).click();
    // First visit only: accept the acceptable use policy (one-time notice).
    await sam.waitForURL(/\/(account\/terms|app\/)/);
    if (sam.url().includes("/account/terms")) {
      await sam.getByLabel(/I have read and agree/).check();
      await sam.getByRole("button", { name: "Accept and continue" }).click();
    }
    await sam.waitForURL(`**/app/${slug}`);

    await page.goto(`/app/${slug}/settings/people`);
    await page.getByRole("link", { name: /Sam Staff/ }).click();
    await page.waitForURL(/\/settings\/people\/[0-9a-f-]{36}/);
    await page.goto(`${page.url()}?tab=departments`);
    const site = page.getByRole("group", { name: "Main site" });
    await site.getByLabel("Whole property (every department)").uncheck();
    await site.getByLabel("Kitchen", { exact: true }).check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();
  });

  await test.step("owner adds open Kitchen and Bar shifts and a Kitchen training shift", async () => {
    await page.goto(`/app/${slug}/rota?week=${week}`);
    await addShift(page, {
      who: "Open shift",
      dayIndex: 1,
      start: "10:00",
      end: "16:00",
      department: "Kitchen",
    });
    await addShift(page, {
      who: "Open shift",
      dayIndex: 1,
      start: "18:00",
      end: "23:00",
      department: "Bar",
    });
    await addShift(page, {
      who: "Sam Staff",
      dayIndex: 3,
      start: "09:00",
      end: "13:00",
      department: "Kitchen",
      training: true,
    });
    await expect(page.getByText("Training", { exact: true }).first()).toBeVisible();
    await page
      .getByRole("group", { name: "Show the rota as" })
      .getByRole("button", { name: "Stats" })
      .click();
    await expect(page.getByText("Training hours").first()).toBeVisible();
    await page
      .getByRole("group", { name: "Show the rota as" })
      .getByRole("button", { name: "Grid" })
      .click();
    await shot(page, "h4-owner-week");
  });

  await test.step("Sam sees and plans only the Kitchen", async () => {
    await sam.goto(`/app/${slug}/rota?week=${week}`);
    const open = sam.getByRole("row").filter({ hasText: "Open shifts" });
    await expect(open.getByText("10:00–16:00")).toBeVisible();
    await expect(open.getByText("18:00–23:00")).toHaveCount(0);
    await sam.getByText("Add a shift", { exact: true }).click();
    const depts = sam.locator("#shift-department option");
    await expect(depts).toHaveText(["Kitchen"]);
    await shot(sam, "h4-department-manager-week");
  });

  await test.step("Sam names someone from his team on the open Kitchen shift", async () => {
    const open = sam.getByRole("row").filter({ hasText: "Open shifts" });
    const picker = open.getByLabel("Assign to someone");
    await expect(picker.locator("option").filter({ hasText: "Olivia Owner" })).toHaveCount(0);
    const option = picker.locator("option").filter({ hasText: "Sam Staff" }).first();
    await picker.selectOption((await option.getAttribute("value")) ?? "");
    await open.getByRole("button", { name: "Assign" }).click();
    await expect(sam.getByText("Shift given to them.")).toBeVisible();
    const row = sam.getByRole("row").filter({ hasText: "Sam Staff" });
    await expect(row.getByText("10:00–16:00")).toBeVisible();
  });

  await test.step("Sam's Build week skips other departments instead of failing at save", async () => {
    const next = plusDays(week, 7);
    const day = plusDays(next, 2);
    const uk = `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
    await sam.goto(`/app/${slug}/rota?week=${next}`);
    await sam.getByRole("button", { name: "Build week" }).click();
    const build = sam.getByRole("dialog", { name: "Build this week" });
    await build.getByLabel("Import from a spreadsheet").setInputFiles({
      name: "rota.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        `Date,Person,Start,End,Break,Department\n${uk},,10:00,16:00,30,Kitchen\n${uk},,18:00,23:00,0,Bar\n${uk},,12:00,14:00,0,\n`,
      ),
    });
    await build.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(build.getByRole("heading", { name: "1 change to add" })).toBeVisible();
    await expect(build.getByText("2 shifts skipped – not your department.")).toBeVisible();
    await shot(sam, "h4-build-week-skipped");
    await build.getByRole("button", { name: "Add 1 change to the board" }).click();
    const saveBar = sam.getByRole("region", { name: "Unsaved rota changes" });
    await saveBar.getByRole("button", { name: "Review and save" }).click();
    const review = sam.getByRole("dialog", { name: "Review and save changes" });
    const confirm = review.getByRole("checkbox");
    if (await confirm.count()) await confirm.check();
    await review.getByRole("button", { name: "Save changes" }).click();
    await expect(saveBar).toBeHidden();
    const open = sam.getByRole("row").filter({ hasText: "Open shifts" });
    await expect(open.getByText("10:00–16:00")).toBeVisible();
  });

  await test.step("the day view offers the same picker for open shifts", async () => {
    await page.goto(`/app/${slug}/rota?week=${week}&view=day&day=${plusDays(week, 1)}`);
    await expect(page.getByLabel("Assign to someone").first()).toBeVisible();
    await shot(page, "h4-day-view-assign");
  });

  expect(consoleErrors).toEqual([]);
  await ownerCtx.close();
  await samCtx.close();
});
