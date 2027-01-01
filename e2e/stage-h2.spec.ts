import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Stage H2: time and attendance. QR clocking on a phone with location
 * (nearby and far away), breaks, the tablet with a PIN, and timesheets with
 * correction and approval. Same accounts as phase2.spec.ts.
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
const LONDON = { latitude: 51.5072, longitude: -0.1276 };
const BIRMINGHAM = { latitude: 52.4862, longitude: -1.8904 };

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

test("Stage H2: clocking by QR and tablet, timesheets and approval", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const phoneCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    permissions: ["geolocation"],
    geolocation: LONDON,
  });
  const phone = await phoneCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, phone])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  let qrPath = "";

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Clock Cafe");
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

  await test.step("owner sets up QR clocking with the property's location", async () => {
    await page.goto(`/app/${slug}/rota/clocking`);
    await expect(page.getByRole("heading", { name: "Clocking settings" })).toBeVisible();
    await page.getByLabel("QR code on their phone").check();
    await page.getByLabel("Latitude").fill(String(LONDON.latitude));
    await page.getByLabel("Longitude").fill(String(LONDON.longitude));
    await page.getByLabel("Allowed distance (metres)").fill("150");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Clocking settings saved.")).toBeVisible();
    await expect(page.getByRole("img", { name: "Clock-in QR code for Main site" })).toBeVisible();
    const href = await page
      .getByRole("link", { name: /\/clock\/[0-9a-f]{32}/ })
      .getAttribute("href");
    qrPath = new URL(href ?? "").pathname;
    await shot(page, "h2a-setup-qr");
  });

  await test.step("the team member scans the code, clocks in nearby, takes a break and clocks out", async () => {
    await phone.goto(qrPath);
    await phone.waitForURL(/\/clock\?location=.*&code=/);
    await expect(phone.getByText("You're not clocked in")).toBeVisible();
    await phone.getByRole("button", { name: "Clock in" }).click();
    await expect(phone.getByText("Clocked in.", { exact: true })).toBeVisible();
    await expect(phone.getByText(/Clocked in since \d\d:\d\d/)).toBeVisible();
    await shot(phone, "h2b-clocked-in");
    await phone.getByRole("button", { name: "Start break" }).click();
    await expect(phone.getByText("You're on a break")).toBeVisible();
    await phone.getByRole("button", { name: "End break" }).click();
    await expect(phone.getByText("Break ended.")).toBeVisible();
    await phone.getByRole("button", { name: "Clock out" }).click();
    await expect(phone.getByText("Clocked out. Thank you!")).toBeVisible();
  });

  await test.step("clocking in far away is recorded and flagged", async () => {
    await phoneCtx.setGeolocation(BIRMINGHAM);
    await phone.goto(qrPath);
    await phone.waitForURL(/\/clock\?location=/);
    await phone.getByRole("button", { name: "Clock in" }).click();
    await expect(phone.getByText(/You seem to be away from the property/)).toBeVisible();
    await phone.getByRole("button", { name: "Clock out" }).click();
    await expect(phone.getByText(/Clocked out/).first()).toBeVisible();
    await phoneCtx.setGeolocation(LONDON);
  });

  await test.step("team members cannot see timesheets or set up clocking", async () => {
    await phone.goto(`/app/${slug}/rota/timesheets`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await phone.goto(`/app/${slug}/rota/clocking`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  await test.step("owner reviews, corrects and approves the timesheets", async () => {
    await page.goto(`/app/${slug}/rota/timesheets`);
    await expect(page.getByRole("heading", { name: "Timesheets", exact: true })).toBeVisible();
    await expect(page.getByText(/Clocked 1\d\d\.\d km away/)).toBeVisible();
    await expect(page.getByText("Not on the rota").first()).toBeVisible();
    await shot(page, "h2c-timesheets");
    await page
      .getByRole("button", { name: /^Correct/ })
      .first()
      .click();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(
      new Date(),
    );
    await page.getByLabel("Clock in", { exact: true }).first().fill(`${today}T00:05`);
    await page.getByLabel("Clock out", { exact: true }).first().fill(`${today}T00:35`);
    await page.getByLabel("Note").first().fill("Checked with Sam");
    await page.getByRole("button", { name: "Save correction" }).first().click();
    await expect(page.getByText("Timesheet corrected. The original times are kept.")).toBeVisible();
    await page.getByRole("button", { name: "Approve 2 entries" }).click();
    await expect(page.getByText("2 entries approved.")).toBeVisible();
    await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();

    const csv = await page.request.get(`/app/${slug}/rota/timesheets/export`);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("Date,Person,Rota start");
  });

  await test.step("the team member sees their approved time", async () => {
    await phone.goto(`/app/${slug}/rota/me`);
    await expect(phone.getByRole("heading", { name: "My time" })).toBeVisible();
    await expect(phone.getByText("Approved", { exact: true }).first()).toBeVisible();
  });

  let kioskLink = "";
  await test.step("owner switches the property to a tablet and makes the tablet link", async () => {
    await page.goto(`/app/${slug}/rota/clocking`);
    await page.getByLabel("Tablet at the property").check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Clocking settings saved.")).toBeVisible();
    await page.getByRole("button", { name: "Make tablet link" }).click();
    kioskLink = await page.getByLabel("Tablet link").inputValue();
    expect(kioskLink).toMatch(/\/kiosk\/[0-9a-f]{48}$/);
  });

  await test.step("the team member looks up their PIN and clocks in on the tablet", async () => {
    await phone.goto(`/app/${slug}/clock`);
    await expect(phone.getByRole("heading", { name: "Clock in on the tablet" })).toBeVisible();
    // The PIN is given by the business; the person can look up their own (10/12/2026).
    await phone.getByRole("button", { name: "Show", exact: true }).click();
    const shown = await phone.getByLabel(/^PIN \d/).getAttribute("aria-label");
    const pin = (shown ?? "").replace(/\D/g, "");
    expect(pin).toMatch(/^\d{4}$/);
    const wrong = pin === "0000" ? "1111" : "0000";

    const tabletCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
    });
    const tablet = await tabletCtx.newPage();
    tablet.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
    await tablet.goto(new URL(kioskLink).pathname);
    await expect(tablet.getByRole("heading", { name: "Main site" })).toBeVisible();
    await shot(tablet, "h2d-kiosk");
    // Only the PIN pad shows: no names until a PIN is right.
    await expect(tablet.getByText(/Sam/)).toHaveCount(0);
    for (const d of wrong) await tablet.getByRole("button", { name: d, exact: true }).click();
    await expect(tablet.getByText("That PIN isn't right. Try again.")).toBeVisible();
    for (const d of pin) await tablet.getByRole("button", { name: d, exact: true }).click();
    await tablet.getByRole("button", { name: "Clock in" }).click();
    await expect(tablet.getByText(/Welcome, Sam.*: clocked in at \d\d:\d\d/)).toBeVisible();
    await shot(tablet, "h2e-kiosk-done");
    await tabletCtx.close();

    await phone.goto(`/app/${slug}`);
    await expect(phone.getByText(/Clocked in since \d\d:\d\d/).first()).toBeVisible();
  });

  expect(consoleErrors).toEqual([]);
});
