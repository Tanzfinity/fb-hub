import { grantAllModules } from "./support/grant-modules";
import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";

/**
 * Events function sheets (05/12/2026): extra booking fields, a ready-made template, sheet
 * writers who cannot see prices, the issued sheet with extra details and the menu, readers and
 * the email link. The owner holds events.manage and events.menu, so the owner uploads the menu
 * (the shared test accounts have no separate head chef).
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const staff = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
};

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

/** A date-time-local value a week ahead at the given hour. */
function inAWeek(hour: number): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString().slice(0, 16);
}

test("Events sheets: fields, template, writers, issued sheet, menu, readers and email", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const staffCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, phone])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("owner creates a workspace, turns Events on and invites staff", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Sheets Hotel");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);

    // Built-in roles can't be edited, so make a Team member copy that writes function sheets.
    await page.goto(`/app/${slug}/settings/roles?new=role`);
    await page.getByLabel("Role name").fill("Sheet writer");
    await page.getByLabel("Start from").selectOption({ label: "Team member" });
    await page.getByRole("button", { name: "Create role" }).click();
    await page.waitForURL(`**/app/${slug}/settings/roles/*`);
    // The permission tiles are labelled with long descriptions, so pick them by key.
    const perm = (key: string) => page.locator(`input[name="permissions"][value="${key}"]`);
    // "Write function sheets"; reading an event needs "View events" as well.
    await page.locator('details:has(input[value="events.sheets"]) > summary').click();
    await perm("events.sheets").check({ force: true });
    await perm("events.view").check({ force: true });
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page.getByText("Changes saved.")).toBeVisible();

    await page.goto(`/app/${slug}/settings/people?new=person`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Sheet writer" });
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();
    await signIn(phone, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await phone.waitForURL("**/invite/**");
    await phone.getByRole("button", { name: "Accept invitation" }).click();
    await phone.waitForURL(/\/(account\/terms|app\/)/);
    if (phone.url().includes("/account/terms")) {
      await phone.getByLabel(/I have read and agree/).check();
      await phone.getByRole("button", { name: "Accept and continue" }).click();
    }
    await phone.waitForURL(`**/app/${slug}`);
  });

  await test.step("owner adds the field Cake and the template Wedding package", async () => {
    await page.goto(`/app/${slug}/events/settings`);
    await page.getByLabel("New field name").fill("Cake");
    await page.getByRole("button", { name: "Add field" }).click();
    await expect(page.getByLabel("Field name").first()).toHaveValue("Cake");

    await page.getByRole("link", { name: "New template" }).click();
    await page.getByLabel("Template name").fill("Wedding package");
    await page.getByLabel("Event type").selectOption({ label: "Wedding" });
    await page.getByLabel("Cake").fill("Two tier");
    await page.getByRole("button", { name: "Add a line" }).click();
    await page.getByLabel("Description").fill("Wedding breakfast");
    await page.getByLabel("Quantity").fill("80");
    await page.getByLabel("Price each (£)").fill("45");
    await page.getByRole("button", { name: "Save template" }).click();
    await page.waitForURL(`**/app/${slug}/events/settings`);
    await expect(page.getByText("Wedding package")).toBeVisible();
  });

  let eventUrl = "";
  await test.step("owner books a wedding with the template and Cake = Three tier", async () => {
    await page.goto(`/app/${slug}/events/new`);
    await page.getByLabel("Event name").fill("E2E Smith wedding");
    await page.getByLabel("Type of event").selectOption({ label: "Wedding" });
    await expect(page.getByLabel("Start from a template")).toContainText("Wedding package");
    await page.getByLabel("Starts").fill(inAWeek(12));
    await page.getByLabel("Finishes").fill(inAWeek(22));
    await page.getByLabel("Expected guests").fill("80");
    await page.getByLabel("Cake").fill("Three tier");
    await page.getByRole("button", { name: "Add booking" }).click();
    // A new booking opens with ?saved=1 (and a warning if a step failed).
    await page.waitForURL(new RegExp(`/app/${slug}/events/[0-9a-f-]{36}(\\?|$)`));
    expect(new URL(page.url()).searchParams.get("warning")).toBeNull();
    eventUrl = page.url().split("?")[0];
    // Confirm so the team can see it.
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Confirmed", { exact: true }).first()).toBeVisible();
  });

  await test.step("staff open the sheet: no prices, priced quantity locked, add a line", async () => {
    await phone.goto(`${eventUrl}/sheet/edit`);
    await expect(phone.getByText("£")).toHaveCount(0);
    await expect(phone.getByLabel("Quantity").first()).toBeDisabled();
    await phone.getByRole("button", { name: "Add a line" }).click();
    await phone.getByLabel("Description").last().fill("Check the cake stand");
    await phone.getByRole("button", { name: "Save working sheet" }).click();
    await expect(phone.getByText("Working sheet saved.")).toBeVisible();
  });

  await test.step("owner uploads a small PDF menu", async () => {
    await page.goto(`${eventUrl}?tab=menu`);
    await page.locator('input[type="file"]').setInputFiles({
      name: "menu.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
    });
    await expect(page.getByText("Menu added.")).toBeVisible();
  });

  await test.step("owner issues the sheet: extra details, staff line and the menu", async () => {
    await page.goto(`${eventUrl}?tab=sheet`);
    await page.getByRole("button", { name: "Issue to the team" }).click();
    await expect(page.getByText(/Function sheet issued/)).toBeVisible();
    await page.goto(`${eventUrl}/sheet`);
    await expect(page.getByRole("heading", { name: "Extra details" })).toBeVisible();
    await expect(page.getByText("Cake", { exact: true }).last()).toBeVisible();
    await expect(page.getByText("Three tier")).toBeVisible();
    await expect(page.getByText("Check the cake stand")).toBeVisible();
    await expect(page.getByText("(version 1)", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  });

  await test.step("owner adds the Kitchen department as readers; the email link is a mailto", async () => {
    // A new workspace has no Kitchen department, so add one at the property first.
    await page.goto(`/app/${slug}/settings/locations`);
    await page.getByLabel("Department name").fill("Kitchen");
    await page.getByLabel("Department type").selectOption({ label: "Kitchen" });
    await page.getByRole("button", { name: "Add department" }).click();
    await expect(page.getByText("Kitchen", { exact: true }).first()).toBeVisible();
    await page.goto(`${eventUrl}?tab=menu`);
    await page.getByLabel("Kitchen").first().check();
    await page.getByRole("button", { name: "Save readers" }).click();
    await expect(page.getByText("Readers saved.")).toBeVisible();
    await page.goto(`${eventUrl}/sheet`);
    const href = await page.getByRole("link", { name: "Email sheet" }).getAttribute("href");
    expect(href?.startsWith("mailto:?subject=Function%20sheet")).toBe(true);
  });

  expect(consoleErrors.filter((e) => !/favicon|Failed to load resource/.test(e))).toEqual([]);
});
