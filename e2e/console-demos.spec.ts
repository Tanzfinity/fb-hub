import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";
import { totp, watchErrors } from "./support/business";
import { test } from "./support/test";

/**
 * Demos that only the owner gives, both ways: from the request to the end, and to "They bought it".
 * On the local app only (scripts/local-app): it makes an administrator and runs the background job itself.
 *   LOCAL_APP_RUN_DIR=… TAVENTRA_DB_DIR=… E2E_BASE_URL=http://localhost:3100 \
 *     pnpm exec playwright test e2e/console-demos.spec.ts --trace off
 * SHOTS_DIR=… also keeps pictures, at twice the size.
 */
type Person = { key: string; email: string; password: string };
const file = path.join(process.env.LOCAL_APP_RUN_DIR ?? "", "users.json");
const ready = !!process.env.LOCAL_APP_RUN_DIR && !!process.env.TAVENTRA_DB_DIR && existsSync(file);
test.skip(!ready, "needs the local app: set LOCAL_APP_RUN_DIR and TAVENTRA_DB_DIR");
test.describe.configure({ mode: "serial" });

const axeSource = readFileSync(
  path.join(process.cwd(), "node_modules/axe-core/axe.min.js"),
  "utf8",
);
declare const axe: {
  run: (
    ctx: Document,
    opts: { runOnly: string[] },
  ) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }>;
};

// Pictures are taken on a new database, so the names can be plain there.
const run = process.env.SHOTS_DIR ? "" : Date.now().toString(36);
const OWN = `Willow Bank ${run}`.trim();
const SAMPLE = `Harling Hotels ${run}`.trim();
const email = `sam.reed${run}@example.com`;
const password = `Willow-bank-2027${run}`;

function sql(query: string) {
  const env = { ...process.env };
  for (const line of readFileSync(path.join(process.env.TAVENTRA_DB_DIR!, "env"), "utf8").split(
    "\n",
  )) {
    const m = /^export (\w+)=['"]?([^'"]*)['"]?$/.exec(line);
    if (m) env[m[1]] = m[2];
  }
  return execFileSync("psql", ["-qAt", "-c", query], {
    env,
    encoding: "utf8",
  }).trim();
}

const contexts: Record<string, Page> = {};
const errors: string[] = [];
async function visitor(browser: Browser, name: string) {
  if (contexts[name]) return contexts[name];
  const context = await browser.newContext({
    deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1,
    viewport: { width: 1280, height: 860 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const seen = watchErrors(page);
  page.on("close", () => errors.push(...seen));
  return (contexts[name] = page);
}

/** No sideways scrolling and no axe violations at both widths in both themes; a picture of each. */
async function look(page: Page, name: string) {
  for (const width of [1280, 360])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 860 });
      // As the theme switch does it: kept in the browser, and put on the page before it shows.
      await page.evaluate((t) => {
        localStorage.setItem("fbhub-theme", t);
        document.documentElement.dataset.theme = t;
      }, theme);
      await page.waitForTimeout(350);
      const ink = await page.evaluate(() => getComputedStyle(document.querySelector("h1")!).color);
      const [r, g, b] = (/lab|lch/.test(ink) ? [] : (ink.match(/[\d.]+/g) ?? [])).map(Number);
      if (r !== undefined)
        expect(r + g + b > 382, `${name}: ${theme} is ${ink}`).toBe(theme === "dark");
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(wide, `${name} ${width} ${theme}: sideways`).toBeLessThanOrEqual(0);
      await page.evaluate(axeSource);
      const found = await page.evaluate(() =>
        axe
          .run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] })
          .then((r) => r.violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 200)}`)),
      );
      expect(found, `${name} ${width} ${theme}`).toEqual([]);
      if (process.env.SHOTS_DIR) {
        mkdirSync(process.env.SHOTS_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(process.env.SHOTS_DIR, `${name}-${width}-${theme}.png`),
          fullPage: true,
        });
      }
    }
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.evaluate(() => {
    localStorage.setItem("fbhub-theme", "light");
    document.documentElement.dataset.theme = "light";
  });
}

const card = (page: Page, business: string) =>
  page.locator("[data-demo]", { has: page.getByRole("heading", { name: business }) });
const fold = async (page: Page, business: string, title: string) => {
  const box = card(page, business).locator("details", {
    has: page.getByText(title, { exact: true }),
  });
  await box.locator("summary").click();
  return box;
};

let ownLink = "";
let sampleLink = "";

const admin = () =>
  (JSON.parse(readFileSync(file, "utf8")) as Person[]).find(
    (p) => p.key === "other-business-owner",
  )!;
/** The seeded person as they were: no administrator, no authenticator app. */
const resetAdmin = () =>
  sql(
    `delete from auth.mfa_factors where user_id = (select id from auth.users where email = '${admin().email}');
     delete from private.platform_admins where user_id = (select id from auth.users where email = '${admin().email}')`,
  );

test.afterAll(async () => {
  if (!ready) return;
  resetAdmin();
  for (const page of Object.values(contexts)) await page.context().close();
});

test("nobody starts a demo by themselves: they ask for one", async ({ browser }) => {
  const page = await visitor(browser, "business");
  await page.goto("/demo?start=1");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await look(page, "demo-page");
  await page.getByRole("main").getByRole("link", { name: "Request a demo" }).first().click();
  await page.waitForURL("**/request-access**");
  await look(page, "request-a-demo");
  await page.getByLabel("Business name").fill(OWN);
  await page.getByLabel("Your name").fill("Sam Reed");
  await page
    .getByLabel(/Work email|Email/)
    .first()
    .fill(email);
  await page.getByRole("button", { name: /Send|Request/ }).click();
  await expect
    .poll(() => sql(`select count(*) from public.access_requests where email = '${email}'`))
    .toBe("1");

  await page.goto("/demo/open#not-a-real-link");
  await expect(page.getByText("This link doesn't open a demo")).toBeVisible();
  await look(page, "link-wrong");
});

test("the owner creates an own workspace from the request", async ({ browser }) => {
  resetAdmin();
  const person = admin();
  sql(
    `insert into private.platform_admins (user_id) select id from auth.users where email = '${person.email}'`,
  );
  const page = await visitor(browser, "console");
  await page.goto("/sign-in?next=/admin/demos");
  await page.getByLabel("Email address").fill(person.email);
  await page.getByLabel("Password").fill(person.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/admin/demos");
  await expect(page.getByText("Two-step sign-in needed")).toBeVisible();
  await look(page, "console-two-step");
  await page.getByRole("link", { name: "Set it up" }).click();
  await page.waitForURL("**/account/security**");
  await page.getByLabel("Your password").fill(person.password);
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())?.trim() ?? "";
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.waitForURL("**/admin/demos");

  await page.goto("/admin/access");
  const request = sql(`select id from public.access_requests where email = '${email}'`);
  await page.locator(`a[href="/admin/demos/new?request=${request}"]`).click();
  await page.waitForURL("**/admin/demos/new?request=**");
  await expect(page.getByLabel("Business name")).toHaveValue(OWN);
  await expect(page.getByLabel("Contact's email")).toHaveValue(email);
  await page.getByRole("button", { name: "30 days" }).click();
  await look(page, "console-create");
  await page.getByRole("button", { name: "Create the demo" }).click();
  await expect(page.getByText("The demo is ready to send")).toBeVisible();
  ownLink = await page.getByRole("textbox", { name: "Personal link" }).inputValue();
  expect(new URL(ownLink).hash.length).toBe(44);
  await look(page, "console-link");
  await page.getByRole("link", { name: "See all demos" }).click();
  await expect(card(page, OWN).getByText("Link not opened yet")).toBeVisible();
  expect(await page.content()).not.toContain(new URL(ownLink).hash.slice(1));
});

test("the business sets up its own workspace, without two-step sign-in", async ({ browser }) => {
  const page = await visitor(browser, "business");
  await page.goto(ownLink);
  await expect(page.getByRole("heading", { name: `Set up ${OWN}` })).toBeVisible();
  expect(page.url()).not.toContain(new URL(ownLink).hash.slice(1));
  expect(await page.title()).not.toContain(OWN);
  await look(page, "own-account");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create my account" }).click();
  await page.waitForURL("**/onboarding");
  await expect(page.getByLabel("Business or group name")).toHaveValue(OWN);
  await look(page, "own-onboarding");
  await page.getByText("Restaurant", { exact: true }).click();
  await page.getByLabel(/First property name/).fill("Main site");
  await page.getByLabel(/I agree to the terms of service/).check();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL("**/app/**");
  await expect(page.locator("[data-demo-banner]")).toContainText("30 days left");
  await look(page, "own-overview");
  const base = new URL(page.url()).pathname;
  await page.goto(`${base}/staff/hr-setup`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Two-step sign-in needed")).toHaveCount(0);

  // Its own colours, as after buying.
  await page.goto(`${base}/settings/colours`);
  await page.getByRole("radio", { name: "Bordo" }).check({ force: true });
  await page.getByRole("button", { name: "Use these colours" }).click();
  await expect(page.locator("[data-colours]").first()).toBeAttached();
  await look(page, "own-colours-settings");
  await page.goto(base);
  await look(page, "own-colours");
});

test("ending it closes the workspace, extending opens it as it was", async ({ browser }) => {
  const console_ = await visitor(browser, "console");
  const page = await visitor(browser, "business");
  await console_.goto("/admin/demos");
  await expect(card(console_, OWN).getByText("Running")).toBeVisible();
  const end = await fold(console_, OWN, "End now");
  await end.getByRole("button", { name: "End this demo now" }).click();
  await expect(
    card(console_, OWN)
      .locator("[class]", { hasText: /^Ended$/ })
      .first(),
  ).toBeVisible();
  await look(console_, "console-ended");

  await page.goto("/app");
  await expect(page.getByRole("heading", { name: new RegExp(OWN) })).toBeVisible();
  const lastDay = sql(
    `select to_char(private.uk_last_day(private.demo_delete_due(d)), 'DD/MM/YYYY') from private.demos d where business_name = '${OWN}'`,
  );
  await expect(page.getByText(`entered is kept until ${lastDay}`)).toBeVisible();
  await look(page, "own-ended");

  // 80 days on: the job announces it, the Console warns, and one click keeps it for 90 more days.
  sql(`update private.demos set created_at = now() - interval '300 days', ends_at = private.uk_day_start(current_date - 80, true) where business_name = '${OWN}';
    update public.organisations o set demo_expires_at = d.ends_at from private.demos d where d.organisation_id = o.id and d.business_name = '${OWN}';
    select private.demo_run_out()`);
  await console_.goto("/admin");
  await expect(
    console_.locator("dl > div", { hasText: "Demos to be deleted soon" }).locator("dd"),
  ).toHaveText("1");
  await look(console_, "console-overview-warning");
  await console_.getByRole("link", { name: "Demos to be deleted soon" }).click();
  await expect(card(console_, OWN).getByText("This demo will soon be deleted")).toBeVisible();
  await look(console_, "console-warning");
  await page.reload();
  await look(page, "own-ended-soon");
  await card(console_, OWN).getByRole("button", { name: "Keep 90 more days" }).click();
  await expect(card(console_, OWN).getByText("This demo will soon be deleted")).toHaveCount(0);
  sql("select private.demo_run_out()");
  await console_.reload();
  await expect(card(console_, OWN).getByText("This demo will soon be deleted")).toHaveCount(0);
  await look(console_, "console-kept");

  await console_.goto("/admin/demos");
  const extend = await fold(console_, OWN, "Extend");
  await extend.getByRole("button", { name: "Open it again" }).click();
  await expect(card(console_, OWN).getByText("Running")).toBeVisible();
  await page.goto("/app");
  await page.waitForURL("**/app/**");
  await expect(page.locator("[data-demo-banner]")).toContainText("14 days left");
});

test("they bought it: the same workspace is a real business that asks for two-step sign-in", async ({
  browser,
}) => {
  const console_ = await visitor(browser, "console");
  const page = await visitor(browser, "business");
  const before = sql(
    `select count(*) from public.locations l join public.organisations o on o.id = l.organisation_id where o.name = '${OWN}'`,
  );
  await console_.goto("/admin/demos");
  const buy = await fold(console_, OWN, "They bought it");
  await look(console_, "console-list");
  await buy.getByRole("button", { name: "Yes, they bought it" }).click();
  await expect(card(console_, OWN).getByRole("link", { name: "Choose their plan" })).toBeVisible();
  await page.goto("/app");
  await page.waitForURL("**/app/**");
  await expect(page.locator("[data-demo-banner]")).toHaveCount(0);
  await expect(page.locator("[data-colours]").first()).toBeAttached();
  await page.goto(`${new URL(page.url()).pathname}/staff/hr-setup`);
  await expect(page.getByText("Two-step sign-in needed").first()).toBeVisible();
  await look(page, "own-bought-two-step");
  expect(
    sql(
      `select count(*) from public.locations l join public.organisations o on o.id = l.organisation_id where o.name = '${OWN}' and not o.is_demo`,
    ),
  ).toBe(before);
});

test("a private copy of Oakmere opens from its link without a password, and is deleted at the end", async ({
  browser,
}) => {
  const console_ = await visitor(browser, "console");
  await console_.goto("/admin/demos/new");
  await console_.getByLabel("Business name").fill(SAMPLE);
  await console_.getByLabel("Contact's name").fill("Alex Moor");
  await console_.getByLabel("Contact's email").fill(`alex.moor${run}@example.com`);
  await console_.getByRole("radio", { name: /Oakmere with example data/ }).check();
  await console_.getByLabel("How many days").fill("3");
  await console_.getByRole("button", { name: "Create the demo" }).click();
  await expect(console_.getByText("The demo is ready to send")).toBeVisible();
  sampleLink = await console_.getByRole("textbox", { name: "Personal link" }).inputValue();

  const page = await visitor(browser, "guest");
  await page.goto(sampleLink);
  await expect(page.getByText("Getting your demo ready…")).toBeVisible();
  await look(page, "sample-preparing");
  sql("select private.demo_work()");
  await page.reload();
  const open = page.getByRole("button", { name: "Open the demo" });
  await expect(open.or(page.getByRole("heading", { name: "Before you start" }))).toBeVisible({
    timeout: 40_000,
  });
  if (await open.count()) await open.click();
  // Everybody reads the acceptable use policy once, here too.
  await page.getByLabel(/I have read and agree to the acceptable use policy/).check();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await page.waitForURL("**/app/**");
  await expect(page.locator("[data-demo-banner]")).toContainText("3 days left");
  expect(await page.content()).not.toContain(SAMPLE);
  await look(page, "sample-overview");
  const base = new URL(page.url()).pathname;
  for (const to of ["/staff/pay", "/finance", "/spa"]) {
    await page.goto(base + to);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Two-step sign-in needed")).toHaveCount(0);
  }

  // A new link: the old one stops.
  await console_.goto("/admin/demos");
  const link = await fold(console_, SAMPLE, "New link");
  await link.getByRole("button", { name: "Make a new link" }).click();
  const second = await link.getByRole("textbox", { name: "Personal link" }).inputValue();
  const other = await visitor(browser, "other");
  await other.goto(sampleLink);
  await expect(other.getByText("This link doesn't open a demo")).toBeVisible();

  const end = await fold(console_, SAMPLE, "End now");
  await end.getByRole("button", { name: "End this demo now" }).click();
  await expect(card(console_, SAMPLE).getByText("Running")).toHaveCount(0);
  await page.goto(base);
  await expect(page.locator("[data-demo-banner]")).toHaveCount(0);
  sql("select private.cleanup_demos()");
  await other.goto(second);
  await expect(other.getByText("Your demo has ended")).toBeVisible();
  await look(other, "sample-ended");
  expect(
    sql(
      `select count(*) from private.demos where business_name = '${SAMPLE}' and organisation_id is not null`,
    ),
  ).toBe("0");
});

test("deleting an ended workspace needs its name typed", async ({ browser }) => {
  const console_ = await visitor(browser, "console");
  await console_.goto("/admin/demos");
  const box = await fold(console_, SAMPLE, "Delete");
  await box.getByRole("textbox").fill("something else");
  await box.getByRole("button", { name: "Delete for good" }).click();
  await expect(box.getByRole("alert")).toBeVisible();
  await box.getByRole("textbox").fill(SAMPLE);
  await box.getByRole("button", { name: "Delete for good" }).click();
  await expect(card(console_, SAMPLE).getByText("Being deleted")).toBeVisible();
  sql("select private.cleanup_demos()");
  await console_.reload();
  await expect(card(console_, SAMPLE)).toHaveCount(0);
  await console_.goto("/admin");
  await expect(console_.getByText("Demo bought").first()).toBeVisible();
  await look(console_, "console-overview");
  expect(errors).toEqual([]);
});
