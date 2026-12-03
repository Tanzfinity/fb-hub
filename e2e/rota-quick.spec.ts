import { expect, test, type Page } from "@playwright/test";

/**
 * Rota quick edits on the week grid (cell and shift menus: add a shift, change
 * the person, make it open, remove it, record same-day leave, mark a day off)
 * and the dashboard's "Who's working today" status colours.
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

const londonToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const plusDays = (iso: string, n: number) =>
  new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
function mondayOf(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

test("Rota quick edits and today's statuses", async ({ browser }) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const today = londonToday();
  const next = plusDays(mondayOf(today), 7);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const staffCtx = await browser.newContext();
  const phone = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  const cell = (date: string) =>
    page.getByRole("button", { name: new RegExp(`^Options for Sam Staff on \\w+ ${ddmm(date)}$`) });
  const menu = () => page.getByRole("dialog");

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Quick Rota");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);

    await page.goto(`/app/${slug}/settings/people`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Team member" });
    await page.getByLabel("Property", { exact: true }).selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();
    await signIn(phone, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await phone.waitForURL("**/invite/**");
    await phone.getByRole("button", { name: "Accept invitation" }).click();
    await phone.waitForURL(`**/app/${slug}`);
    await staffCtx.close();
  });

  await test.step("add a shift from a cell, change the person, make it open, remove it", async () => {
    await page.goto(`/app/${slug}/rota?week=${next}`);
    await cell(next).click();
    await menu().getByRole("button", { name: "Add a shift" }).click();
    await menu().getByLabel("Start").fill("10:00");
    await menu().getByLabel("End").fill("18:00");
    await menu().getByRole("button", { name: "Add shift" }).click();
    await expect(page.getByText("Shift added").last()).toBeVisible();
    const samRow = page
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /Sam Staff/ }) });
    await expect(samRow.getByRole("link", { name: /10:00–18:00/ })).toBeVisible();

    // Make it an open shift: it moves to the open shifts row.
    await samRow.getByRole("button", { name: "Shift options, 10:00–18:00" }).click();
    await menu().getByRole("button", { name: "Make it an open shift" }).click();
    await expect(page.getByText("Shift moved").last()).toBeVisible();
    await expect(samRow.getByRole("link", { name: /10:00–18:00/ })).toHaveCount(0);

    // Change the person on the open shift back to Sam, then remove it.
    const openRow = page
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: "Open shifts" }) });
    await openRow.getByRole("button", { name: "Shift options, 10:00–18:00" }).click();
    await menu().getByLabel("Change person").selectOption({ label: "Sam Staff" });
    await menu().getByRole("button", { name: "Change", exact: true }).click();
    await expect(samRow.getByRole("link", { name: /10:00–18:00/ })).toBeVisible();
    await samRow.getByRole("button", { name: "Shift options, 10:00–18:00" }).click();
    await menu().getByRole("button", { name: "Remove shift" }).click();
    await menu().getByRole("button", { name: "Confirm: remove this shift" }).click();
    await expect(page.getByText("Shift removed.")).toBeVisible();
    await expect(page.getByRole("link", { name: /10:00–18:00/ })).toHaveCount(0);
  });

  await test.step("mark a day off, then clear it", async () => {
    const tue = plusDays(next, 1);
    await cell(tue).click();
    await menu().getByRole("button", { name: "Mark as day off" }).click();
    await expect(page.getByText("Day off marked.")).toBeVisible();
    const samRow = page
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /Sam Staff/ }) });
    await expect(samRow.getByText("Day off", { exact: true })).toBeVisible();
    await cell(tue).click();
    await menu().getByRole("button", { name: "Remove day off" }).click();
    await expect(page.getByText("Day off removed.")).toBeVisible();
    await expect(samRow.getByText("Day off", { exact: true })).toHaveCount(0);
  });

  await test.step("today: a published shift shows on the dashboard, then same-day leave", async () => {
    await page.goto(`/app/${slug}/rota`);
    await cell(today).click();
    await menu().getByRole("button", { name: "Add a shift" }).click();
    await menu().getByLabel("Start").fill("00:05");
    await menu().getByLabel("End").fill("23:55");
    await menu().getByRole("button", { name: "Add shift" }).click();
    await expect(page.getByText("Shift added").last()).toBeVisible();
    await page.getByRole("button", { name: /^Publish/ }).click();
    await expect(page.getByRole("button", { name: "All published" })).toBeVisible();

    await page.goto(`/app/${slug}`);
    const card = page
      .locator("div")
      .filter({ has: page.getByText("Who's working today") })
      .last();
    const row = card.locator("[data-status]").filter({ hasText: "Sam Staff" });
    await expect(row).toHaveAttribute("data-status", /working|notIn/);

    await page.goto(`/app/${slug}/rota`);
    await cell(today).click();
    await menu().getByRole("button", { name: "Record leave from this day" }).click();
    await menu().getByLabel("Turn their shifts on these days into open shifts").uncheck();
    await menu().getByRole("button", { name: "Record leave" }).click();
    await expect(page.getByText("Leave recorded.")).toBeVisible();

    await page.goto(`/app/${slug}`);
    await expect(row).toHaveAttribute("data-status", "leave");
    if (shots) await page.screenshot({ path: `${shots}/dashboard-working-today.png` });
  });

  expect(consoleErrors.filter((e) => !/favicon|Failed to load resource/.test(e))).toEqual([]);
  await ctx.close();
});
