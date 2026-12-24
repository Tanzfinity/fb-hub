import { expect, test, type Page } from "@playwright/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Stage H3a: types of leave and bank holidays. Default UK types, a custom type
 * that needs no approval, bank holidays on the rota, and a manager recording a
 * no-show the person can't withdraw. Same accounts as phase2.spec.ts.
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

test("Stage H3a: types of leave, bank holidays and recorded absences", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const week = nextMonday();
  const nextYear = Number(week.slice(0, 4)) + 1;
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
    await page.getByLabel("Business or group name").fill("E2E Leave Bistro");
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

  await test.step("the workspace starts with the default leave types", async () => {
    await page.goto(`/app/${slug}/rota`);
    await page.getByRole("link", { name: "Leave and absence" }).click();
    await page.getByRole("link", { name: "Types of leave" }).click();
    await expect(page.getByRole("heading", { name: "Types of leave" })).toBeVisible();
    for (const name of [
      "Holiday leave",
      "Bank holiday",
      "TOIL (lieu day)",
      "No-show",
      "Statutory sick leave",
    ])
      await expect(page.getByRole("listitem").filter({ hasText: name }).first()).toBeVisible();
    await expect(
      page.getByText(/records only that someone was off, never the reason/),
    ).toBeVisible();
  });

  await test.step("owner adds a type that needs no approval", async () => {
    await page.goto(`/app/${slug}/rota/leave?tab=types&new=1`);
    await page.locator("#new-type-name").fill("Study leave");
    const form = page.locator("form").filter({ has: page.locator("#new-type-name") });
    await form.getByText("Needs a manager's approval").click();
    await form.getByRole("button", { name: "Add a type of leave" }).click();
    await expect(page.getByText("Type of leave added.")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Study leave" })).toBeVisible();
  });

  await test.step("bank holidays: standard dates and a one-off day on the rota", async () => {
    await page.goto(`/app/${slug}/rota/leave?tab=bank`);
    await page.getByRole("button", { name: `Add standard dates for ${nextYear}` }).click();
    await expect(page.getByText(`Standard bank holidays for ${nextYear} added.`)).toBeVisible();
    await expect(page.getByText("Christmas Day").first()).toBeVisible();

    await page.locator("#bh-date").fill(plusDays(week, 2));
    await page.locator("#bh-name").fill("Town festival");
    await page.getByRole("button", { name: "Add a day" }).click();
    await expect(page.getByText("Bank holiday added.")).toBeVisible();
    await shot(page, "h3a-leave-settings");

    await page.goto(`/app/${slug}/rota?week=${week}`);
    await expect(page.getByRole("columnheader", { name: /Wed.*Town festival/ })).toBeVisible();
  });

  await test.step("the team member books Study leave and it is approved at once", async () => {
    await phone.goto(`/app/${slug}/requests?new=leave`);
    await phone.getByLabel("Type of leave").selectOption({ label: "Study leave" });
    const day = plusDays(week, 3);
    await phone.getByLabel("First day").fill(day);
    await phone.getByLabel("Last day").fill(day);
    await phone.getByRole("button", { name: "Send request" }).click();
    await expect(phone.getByText("Leave booked.")).toBeVisible();
    const row = phone.getByRole("listitem").filter({ hasText: "Study leave" });
    await expect(row.getByText("Approved", { exact: true })).toBeVisible();
    // Manager-only types are not offered.
    await expect(
      phone.getByLabel("Type of leave").locator("option", { hasText: "No-show" }),
    ).toHaveCount(0);
  });

  await test.step("owner records a no-show; the person sees it but can't cancel it", async () => {
    await page.goto(`/app/${slug}/rota/leave`);
    await page.locator("#rec-person").selectOption({ label: "Sam Staff" });
    await page.locator("#rec-type").selectOption({ label: "No-show" });
    await page.locator("#rec-from").fill(plusDays(week, 4));
    await page.locator("#rec-to").fill(plusDays(week, 4));
    // Recording over someone's unavailability or a short-staffed day needs this tick.
    await page.getByRole("checkbox", { name: "I have checked the cover" }).check();
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Recorded. They've been told.")).toBeVisible();

    await page.goto(`/app/${slug}/rota?week=${week}`);
    const sam = page.getByRole("row").filter({ hasText: "Sam Staff" });
    await expect(sam.getByText("Study leave")).toBeVisible();
    await expect(sam.getByText("No-show")).toBeVisible();
    await shot(page, "h3a-rota");

    await phone.goto(`/app/${slug}/requests`);
    // The request row holds its own History list, so the outer row is the first match.
    const row = phone.getByRole("listitem").filter({ hasText: "No-show" }).first();
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: /Cancel this leave|Withdraw/ })).toHaveCount(0);
  });

  await test.step("owner withdraws the recorded no-show", async () => {
    await page.goto(`/app/${slug}/rota/leave`);
    await page.getByRole("button", { name: "Withdraw" }).first().click();
    await expect(page.getByText("Withdrawn.")).toBeVisible();
    await page.goto(`/app/${slug}/rota?week=${week}`);
    await expect(
      page.getByRole("row").filter({ hasText: "Sam Staff" }).getByText("No-show"),
    ).toHaveCount(0);
  });

  expect(consoleErrors).toEqual([]);
  await ownerCtx.close();
  await staffCtx.close();
});
