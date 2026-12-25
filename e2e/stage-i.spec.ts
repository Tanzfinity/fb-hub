import { createHmac } from "node:crypto";
import { grantAllModules } from "./support/grant-modules";
import { expect, type Page } from "@playwright/test";
import { openAddShift } from "./support/rota";
import { test } from "./support/test";

/**
 * Stage I: HR & Pay. A team member fills in their own personal details; the
 * owner must set up two-step sign-in (an authenticator app) before seeing them,
 * reveals the NI number (logged), sets a pay rate, opens Pay & payroll and the
 * HR access log, and is asked for a code at the next sign-in. The test removes
 * the authenticator app at the end so the shared account keeps working.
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

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as authenticator apps compute it. */
function totp(secret: string, at = Date.now()): { code: string; window: number } {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const window = Math.floor(at / 30000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(window));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
  return { code: n, window };
}

/** A code from a time window that has not been used yet (codes cannot be reused). */
async function freshCode(page: Page, secret: string, lastWindow: number) {
  let next = totp(secret);
  while (next.window <= lastWindow) {
    await page.waitForTimeout(1000);
    next = totp(secret);
  }
  return next;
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

test("Stage I: personal details, two-step sign-in, pay and the access log", async ({ browser }) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const phoneCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  const phone = await phoneCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, phone])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  let secret = "";
  let lastWindow = 0;
  let staffProfile = "";

  await test.step("owner creates a workspace, switches on HR & Pay and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E HR Bistro");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    await page.goto(`/app/${slug}/settings/modules`);
    for (const name of [/^Staff Management/, /^HR & Pay/]) {
      // Granting switched it on.
      await expect(
        page
          .getByRole("listitem")
          .filter({ hasText: name })
          .getByRole("button", { name: "Switch off" }),
      ).toBeVisible();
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

  await test.step("the team member fills in their own details (no code needed for their own)", async () => {
    await phone.goto(`/app/${slug}/me`);
    await phone.getByRole("link", { name: /My staff record/ }).click();
    await phone.waitForURL(`**/app/${slug}/staff/*`);
    // Pay and personal details are one tab of the record.
    staffProfile = `${new URL(phone.url()).pathname}?tab=pay`;
    await phone.goto(staffProfile);
    await phone.getByLabel("Legal name").fill("Samuel Staff");
    await phone.getByLabel("Date of birth").fill("1999-04-01");
    await phone.getByLabel("National Insurance number").fill("ab 12 34 56 c");
    await phone.getByLabel("Postcode").fill("sw1a 1aa");
    await phone.getByLabel("Emergency contact", { exact: true }).fill("Pat Staff");
    await phone.getByRole("button", { name: "Save personal details" }).click();
    await expect(phone.getByText("Personal details saved.")).toBeVisible();
    await phone.reload();
    await expect(phone.getByText("•• •• •• 56 C")).toBeVisible();
    await expect(phone.getByLabel("Postcode")).toHaveValue("SW1A 1AA");
    await expect(phone.getByText("No pay rate recorded yet.")).toBeVisible();
    // Bad numbers are refused by the database.
    await phone.getByLabel("National Insurance number").fill("GB 12 34 56 A");
    await phone.getByRole("button", { name: "Save personal details" }).click();
    await expect(phone.getByText(/does not look right/)).toBeVisible();
    await shot(phone, "i1-own-details");
  });

  await test.step("the owner must set up two-step sign-in before seeing anyone's details", async () => {
    await page.goto(staffProfile);
    await expect(page.getByText("Samuel Staff")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Set up two-step sign-in" }).first()).toBeVisible();
    await shot(page, "i2-mfa-needed");
    await page.getByRole("link", { name: "Set up two-step sign-in" }).first().click();
    await page.waitForURL("**/account/security**");
    await page.getByLabel("Your password").fill(owner.password);
    await page.getByRole("button", { name: "Set up an authenticator app" }).click();
    secret = (await page.getByTestId("totp-secret").textContent())?.trim() ?? "";
    expect(secret.length).toBeGreaterThan(15);
    await shot(page, "i3-mfa-setup");
    const c = totp(secret);
    lastWindow = c.window;
    await page.getByLabel("6-digit code").fill(c.code);
    await page.getByRole("button", { name: "Turn on" }).click();
    await page.waitForURL((url) => url.pathname + url.search === staffProfile);
  });

  await test.step("after the code: details, full NI number (logged), payroll ID and a pay rate", async () => {
    await expect(page.getByLabel("Legal name")).toHaveValue("Samuel Staff");
    await page.getByRole("button", { name: "Show full number" }).click();
    await expect(page.getByTestId("ni-full")).toHaveText("AB 12 34 56 C");
    await page.getByLabel("Payroll ID").fill("EMP-7");
    await page.getByRole("button", { name: "Save personal details" }).click();
    await expect(page.getByText("Personal details saved.")).toBeVisible();

    await page.getByLabel("Amount (£)").fill("12.21");
    await page.getByRole("button", { name: "Add pay rate" }).click();
    await expect(page.getByText("£12.21 an hour")).toBeVisible();
    await shot(page, "i4-hr-panel");
  });

  await test.step("the team member sees their own pay; colleagues' pages stay closed", async () => {
    await phone.reload();
    await expect(phone.getByText("£12.21 an hour")).toBeVisible();
    await phone.goto(`/app/${slug}/staff/pay`);
    await expect(phone.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  await test.step("Pay & payroll, the rota's labour cost and the HR access log", async () => {
    await page.goto(`/app/${slug}/staff/pay`);
    await expect(page.getByRole("heading", { name: "Pay & payroll" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "£12.21 an hour" })).toBeVisible();
    await page.goto(`/app/${slug}/staff/pay?view=payroll`);
    await page.getByRole("button", { name: "Show" }).click();
    await expect(
      page.getByText("No finished timesheets in this period.").filter({ visible: true }),
    ).toBeVisible();
    await shot(page, "i5-pay");

    await page.goto(`/app/${slug}/rota`);
    // Labour cost sits in "Totals and filters", which starts closed.
    await page.getByRole("button", { name: "Totals and filters" }).click();
    await expect(page.getByText(/Estimated labour cost this week: £0\.00/)).toBeVisible();

    await page.goto(`/app/${slug}/staff/hr-log`);
    await expect(page.getByRole("heading", { name: "HR access log", level: 1 })).toBeVisible();
    for (const what of [
      "Showed the full National Insurance number",
      "Added a pay rate",
      "Exported payroll",
    ]) {
      await expect(page.getByRole("cell", { name: what }).first()).toBeVisible();
    }
    await shot(page, "i6-access-log");
  });

  await test.step("H3b: they worked it, then payroll checks block the export until fixed", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(
      new Date(),
    );
    const y = new Date(`${today}T12:00:00Z`);
    y.setUTCDate(y.getUTCDate() - 1);
    const yesterday = y.toISOString().slice(0, 10);
    const dayIndex = (y.getUTCDay() + 6) % 7;
    y.setUTCDate(y.getUTCDate() - dayIndex);
    const week = y.toISOString().slice(0, 10);

    // A shift yesterday that nobody clocked.
    await page.goto(`/app/${slug}/rota?week=${week}`);
    await openAddShift(page);
    const who = page.getByLabel("Who");
    const option = who.locator("option").filter({ hasText: "Sam Staff" }).first();
    await who.selectOption((await option.getAttribute("value")) ?? "");
    await page.getByLabel("Day", { exact: true }).selectOption({ index: dayIndex });
    await page.getByLabel("Start", { exact: true }).fill("10:00");
    await page.getByLabel("Finish").fill("15:00");
    await page.getByRole("button", { name: "Add shift" }).click();
    await expect(page.getByText(/Shift added/).last()).toBeVisible();
    await publishWeek(page);

    // Timesheets: add the time as rostered, then approve it.
    await page.goto(`/app/${slug}/rota/timesheets?week=${week}`);
    await page.getByRole("button", { name: "They worked it" }).click();
    await expect(page.getByText("Time added as rostered.")).toBeVisible();
    await expect(page.getByText("±0 min against the rota")).toBeVisible();
    await page.getByRole("button", { name: /^Approve ?, / }).click();
    await expect(page.getByText("Approved.").first()).toBeVisible();
    await shot(page, "h3b-timesheets");
    await page.goto(`/app/${slug}/rota/timesheets?week=${week}&view=cost`);
    await expect(page.getByRole("heading", { name: "Rota against clocked cost" })).toBeVisible();

    // The pay rate starts today, so yesterday's hours have no rate: the export is blocked.
    const pay = `/app/${slug}/staff/pay?run=1&from=${yesterday}&to=${today}`;
    await page.goto(pay);
    await expect(page.getByRole("heading", { name: "Ready for payroll?" })).toBeVisible();
    await expect(page.getByText(/no pay rate from/)).toBeVisible();
    await expect(page.getByText("Export blocked")).toBeVisible();
    const blocked = await page.request.get(
      `/app/${slug}/staff/pay/export?from=${yesterday}&to=${today}`,
    );
    expect(blocked.status()).toBe(409);
    await shot(page, "h3b-payroll-blocked");

    // At or above the 2026 minimum wage (£12.71), or the payroll check blocks the export.
    // Backdate the rate: ready, and the CSV has the new columns.
    await page.goto(staffProfile);
    if (!(await page.getByLabel("Amount (£)").isVisible()))
      await page
        .locator("summary")
        .filter({ hasText: /pay rate/i })
        .first()
        .click();
    await page.getByLabel("Amount (£)").fill("12.80");
    await page.locator('input[name="effectiveFrom"]').fill(yesterday);
    await page.getByRole("button", { name: "Add pay rate" }).click();
    await expect(page.getByText(/Pay rate (added|saved)/)).toBeVisible();
    await page.goto(pay);
    await expect(page.getByText("Nothing to fix for this period.")).toBeVisible();
    const csv = await page.request.get(
      `/app/${slug}/staff/pay/export?from=${yesterday}&to=${today}`,
    );
    expect(csv.status()).toBe(200);
    const body = await csv.text();
    expect(body).toContain("Paid leave hours");
    expect(body).toContain("57.60"); // 4.5 paid hours (30 min break) × £12.80
  });

  await test.step("the next sign-in asks for a code", async () => {
    await ownerCtx.clearCookies();
    await signIn(page, owner, `/sign-in?next=/app/${slug}/staff/hr-log`);
    await page.waitForURL("**/verify**");
    const c = await freshCode(page, secret, lastWindow);
    lastWindow = c.window;
    await page.getByLabel("6-digit code").fill(c.code);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForURL(`**/app/${slug}/staff/hr-log`);
    await expect(page.getByRole("heading", { name: "HR access log", level: 1 })).toBeVisible();
  });

  await test.step("clean up: remove the authenticator app", async () => {
    await page.goto("/account/security");
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText("Off.")).toBeVisible();
  });

  // 404: the colleague's closed page. 422: Supabase refusing a code check that came from
  // a different IP than its challenge (this sandbox's proxy); the app retries it.
  expect(consoleErrors.filter((e) => !e.includes("404") && !e.includes("422"))).toEqual([]);
  await ownerCtx.close();
  await phoneCtx.close();
});
