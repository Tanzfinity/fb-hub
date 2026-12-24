import { expect, test, type Page } from "@playwright/test";

/** Opens the rota's More menu (views, this week's actions, downloads). */
const openMore = (page: Page) =>
  page
    .locator("summary")
    .filter({ hasText: /^More$/ })
    .click();
import { grantAllModules } from "./support/grant-modules";

/**
 * Rota views: department colours, department filter, grouping by department,
 * the day view of who is working, and the printable weekly rota.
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

function nextMonday() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

async function addShift(
  page: Page,
  o: { who: string; day: number; start: string; end: string; dept: string },
) {
  const panel = page.locator("details").filter({ hasText: "Add a shift" });
  await expect(panel).toBeVisible();
  if ((await panel.getAttribute("open")) === null) await panel.locator("summary").click();
  const who = page.getByLabel("Who");
  const option = who.locator("option").filter({ hasText: o.who }).first();
  await who.selectOption((await option.getAttribute("value")) ?? "");
  await page.getByLabel("Day", { exact: true }).selectOption({ index: o.day });
  await page.getByLabel("Start", { exact: true }).fill(o.start);
  await page.getByLabel("Finish").fill(o.end);
  await page.locator("#shift-department").selectOption({ label: o.dept });
  const add = page.getByRole("button", { name: "Add shift" });
  await add.click();
  await expect(page.getByText(/Shift added/).last()).toBeVisible();
  await expect(add).toBeEnabled();
}

test("Rota views: colours, department filter, day view and printing", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const week = nextMonday();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const phoneCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await phoneCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, phone])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("owner sets up Kitchen and Bar with colours and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Views Hotel");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Hotel", { exact: true }).click();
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
    const barColour = page.getByLabel("Rota colour for Bar");
    await expect(barColour).toHaveValue("violet");
    const saved = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().includes("/settings/locations"),
    );
    await barColour.selectOption("green");
    await saved;
    await expect(barColour).toHaveValue("green");
    await page.reload();
    await expect(page.getByLabel("Rota colour for Bar")).toHaveValue("green");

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

  await test.step("owner plans Kitchen and Bar shifts and publishes", async () => {
    await page.goto(`/app/${slug}/rota?week=${week}`);
    await addShift(page, {
      who: "Sam Staff",
      day: 0,
      start: "07:00",
      end: "15:00",
      dept: "Kitchen",
    });
    await addShift(page, {
      who: "Sam Staff",
      day: 4,
      start: "17:00",
      end: "23:00",
      dept: "Bar",
    });
    await addShift(page, { who: "Sam Staff", day: 2, start: "18:00", end: "23:30", dept: "Bar" });
    await page.getByRole("button", { name: "Publish rota" }).click();
    const publish = page.getByRole("dialog", { name: "Publish this week" });
    await publish.getByRole("checkbox").check();
    await publish.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Published", { exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Departments" }).getByText("Bar")).toBeVisible();
  });

  await test.step("filter by department and group by department", async () => {
    // Department pills: tapping Bar shows only Bar; tapping it again shows every department.
    const pills = page.getByRole("group", { name: "Departments" });
    await pills.getByRole("link", { name: "Bar" }).click();
    await page.waitForURL((u) => (u.searchParams.get("dept") ?? "all") !== "all");
    const grid = page.getByRole("table");
    await expect(grid.getByText("17:00–23:00")).toBeVisible();
    await expect(grid.getByText("07:00–15:00")).toHaveCount(0);
    await pills.getByRole("link", { name: "Bar" }).click();
    await page.waitForURL(/dept=all/);
    // Grouped by department as standard (Sam has more Bar shifts, so sits under Bar); the More
    // menu changes it.
    await expect(page.getByRole("table").getByText(/^Bar ·/)).toBeVisible();
    await openMore(page);
    await page.getByLabel("Group by").selectOption({ label: "Person" });
    await page.waitForURL(/group=staff/);
    await openMore(page);
    await page.getByLabel("Group by").selectOption({ label: "Department" });
    await page.waitForURL(/group=department/);
    await shot(page, "hv1-grouped");
  });

  await test.step("the day view shows who is working that day", async () => {
    // The view picker beside the week line (Day, Week, 2 weeks, Dates).
    await page
      .getByRole("group", { name: "Show the rota as" })
      .getByRole("link", { name: "Day", exact: true })
      .click();
    await page.waitForURL(/view=day/);
    await page.getByRole("link", { name: /^Mon \d/ }).click();
    const list = page.getByRole("list", { name: "Who's working" });
    await expect(list.getByText("Sam Staff", { exact: true })).toBeVisible();
    await expect(list.getByText("07:00–15:00", { exact: true })).toBeVisible();
    await expect(page.getByText(/1 person · 1 shift/)).toBeVisible();
    await shot(page, "hv2-day");
  });

  await test.step("print the Bar rota for the week", async () => {
    await page.goto(`/app/${slug}/rota/print?week=${week}&dept=all`);
    await page.getByLabel("Department", { exact: true }).selectOption({ label: "Bar" });
    await page.getByLabel("Page", { exact: true }).selectOption({ label: "A4 landscape" });
    await page.getByRole("button", { name: "Update preview" }).click();
    await expect(page.getByRole("heading", { name: "Rota · Bar" })).toBeVisible();
    await expect(page.getByText("18:00–23:30")).toBeVisible();
    await expect(page.getByText("07:00–15:00")).toHaveCount(0);
    await shot(page, "hv3-print");
    await page.getByLabel("Layout", { exact: true }).selectOption({ label: "One page per day" });
    await page.getByRole("button", { name: "Update preview" }).click();
    await expect(page.getByRole("heading", { name: "Rota · Bar" })).toHaveCount(7);
  });

  await test.step("team members can print the published rota too", async () => {
    await phone.goto(`/app/${slug}/rota/print?week=${week}`);
    await expect(phone.getByRole("heading", { name: "Rota · All departments" })).toBeVisible();
    await expect(phone.getByText("Include draft shifts")).toHaveCount(0);
  });

  expect(consoleErrors).toEqual([]);
});
