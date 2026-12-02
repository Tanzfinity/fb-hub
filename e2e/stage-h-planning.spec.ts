import { expect, test, type Page } from "@playwright/test";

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
  const panel = page.locator("details").filter({ hasText: "Add a shift" });
  await expect(panel).toBeVisible();
  if ((await panel.getAttribute("open")) === null)
    await page.getByText("Add a shift", { exact: true }).click();
  await expect(who).toBeVisible();
  const option = who.locator("option").filter({ hasText: opts.who }).first();
  await who.selectOption((await option.getAttribute("value")) ?? "");
  await page.getByLabel("Day").selectOption({ index: opts.dayIndex });
  await page.getByLabel("Start", { exact: true }).fill(opts.start);
  await page.getByLabel("Finish").fill(opts.end);
  if (opts.role) await page.getByLabel("Role on this shift").fill(opts.role);
  const add = page.getByRole("button", { name: "Add shift" });
  await add.click();
  await expect(page.getByText(/Shift added/).last()).toBeVisible();
  await expect(add).toBeEnabled();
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
  });

  await test.step("owner sets a staffing level and turns off swap approval", async () => {
    await page.goto(`/app/${slug}/rota/planning`);
    await expect(page.getByRole("heading", { name: "Staffing levels and settings" })).toBeVisible();
    await page.getByText("Fri", { exact: true }).click();
    await page.getByLabel("From").fill("18:00");
    await page.getByLabel("Until").fill("22:00");
    await page.getByLabel("People needed").fill("2");
    await page.getByRole("button", { name: "Add staffing level" }).click();
    await expect(page.getByText("Staffing level saved.")).toBeVisible();
    await expect(page.getByText(/2 people · anyone/)).toBeVisible();

    await page.getByText("Shift swaps need a manager's approval").click();
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Rota settings saved.")).toBeVisible();
  });

  await test.step("owner plans the week: cover, suggestions and Fill open shifts", async () => {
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
    const staffing = grid.getByRole("row").filter({ hasText: "Staffing" });
    await expect(staffing.getByText("0/2 people")).toBeVisible();

    // The who's-free picker: Sam already works on Monday.
    await page.getByLabel("Day").selectOption({ index: 0 });
    await expect(
      page.getByLabel("Who").locator("option", { hasText: /Sam Staff — Working 09:00–17:00/ }),
    ).toHaveCount(1);

    await grid.getByRole("link", { name: /17:00–23:00/ }).click();
    await expect(page.getByRole("heading", { name: "Who could take this shift" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Give to Sam Staff" })).toBeVisible();
    await shot(page, "hb1-suggestions");
    await page.getByRole("link", { name: "Back to the rota" }).click();

    await page.getByRole("button", { name: "Fill 1 open shift" }).click();
    await expect(page.getByText(/1 open shift filled/)).toBeVisible();
    await expect(staffing.getByText("1/2 people")).toBeVisible();
    await shot(page, "hb2-cover");
  });

  await test.step("drag a shift to another day, and download the week", async () => {
    const grid = page.getByRole("table");
    const sam = grid.getByRole("row").filter({ hasText: "Sam Staff" });
    const chip = sam.getByRole("link", { name: /09:00–17:00/ });
    await chip.dragTo(sam.getByRole("cell").nth(2)); // Wednesday
    await expect(page.getByText("Shift moved.")).toBeVisible();
    await expect(sam.getByRole("cell").nth(2).getByText("09:00–17:00")).toBeVisible();

    const csv = await page.request.get(`/app/${slug}/rota/export?week=${week}`);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("Date,Person,Start,Finish");
  });

  await test.step("save the week as a template and use it the following week", async () => {
    await page.getByText("Templates", { exact: true }).click();
    await page.getByLabel("Save this week as a template").fill("Standard week");
    await page.getByRole("button", { name: "Save template" }).click();
    await expect(page.getByText(/Template saved with 2 shifts/)).toBeVisible();
    await page.getByRole("button", { name: "Publish 2 shifts" }).click();
    await expect(page.getByText(/2 shifts published/)).toBeVisible();

    await page.goto(`/app/${slug}/rota?week=${plusDays(week, 7)}`);
    await page.getByText("Templates", { exact: true }).click();
    await page.getByRole("button", { name: "Use Standard week" }).click();
    await expect(page.getByText(/2 shifts added as drafts/)).toBeVisible();
  });

  await test.step("the team member sees their leave balance and offers a shift", async () => {
    await phone.goto(`/app/${slug}/rota/me`);
    await expect(phone.getByText("Days left")).toBeVisible();
    await expect(phone.getByText(/28 days for the leave year/)).toBeVisible();
    await phone.getByText("Can't make it? Offer this shift").first().click();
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
    await expect(page.getByRole("heading", { name: "Who's working today" })).toBeVisible();
  });

  expect(consoleErrors).toEqual([]);
});
