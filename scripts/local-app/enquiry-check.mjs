#!/usr/bin/env node
// Events online enquiries on a business's own website, in a real browser. LOCAL TEST ONLY.
//   node scripts/local-app/enquiry-check.mjs [--shots <folder>] [--axe <axe.min.js>]
// Needs a running local app (start.sh). A manager switches the form on, made-up websites show it
// (one listed, one not), visitors send enquiries, and the manager books, declines and marks spam.
// The websites are answered by the browser itself, so nothing leaves this machine. Runs again.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: { shots: { type: "string" }, axe: { type: "string" } },
});
const db = process.env.TAVENTRA_DB_DIR;
const runDir = process.env.LOCAL_APP_RUN_DIR ?? `${db}-app`;
const people = JSON.parse(fs.readFileSync(path.join(runDir, "users.json"), "utf8"));
const base = `http://localhost:${process.env.LOCAL_APP_PORT ?? 3100}`;
const axe = options.axe ? fs.readFileSync(options.axe, "utf8") : null;
const { chromium } = createRequire(import.meta.url)("playwright");
const LISTED = "https://www.hotel.test";
const UNLISTED = "https://www.other.test";

const sql = (text) =>
  execFileSync("bash", ["-c", `source "${db}/env" && psql -tAq -v ON_ERROR_STOP=1`], {
    input: text,
    encoding: "utf8",
  }).trim();
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${ok || !detail ? "" : `: ${detail}`}`);
};

// Chromium stops public websites reaching localhost. That rule cannot apply to the real site, so it
// is off in this test browser; frame-ancestors, sandboxing and cross-origin rules all stay on.
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks"] });
const shot = async (page, name, fullPage = true) => {
  if (!options.shots) return;
  fs.mkdirSync(options.shots, { recursive: true });
  await page.screenshot({ path: path.join(options.shots, `${name}.png`), fullPage });
};
/** Sideways scrolling and accessibility faults on the page as it is now. */
async function look(page, name) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  let faults = [];
  if (axe) {
    await page.evaluate(axe);
    faults = await page.evaluate(async () =>
      (
        await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] })
      ).violations.map((v) => `${v.id} x${v.nodes.length} ${v.nodes[0].target}`),
    );
  }
  check(
    `${name}: fits, no accessibility faults`,
    wide <= 0 && !faults.length,
    `${wide}px ${faults}`,
  );
}

const manager = people.find((p) => p.key === "general-manager");
const context = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  bypassCSP: true,
});
const staff = await context.newPage();
staff.setDefaultTimeout(10_000);
await staff.goto(`${base}/sign-in`);
await staff.locator('input[name="email"]').fill(manager.email);
await staff.locator('input[name="password"]').fill(manager.password);
await staff.locator('button[type="submit"]').first().click();
await staff.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
const [org, property, slug] = sql(
  "select organisation_id, location_id, slug from public.ev_online_settings limit 1",
).split("|");
await context.addCookies([{ name: `fbhub-property-${org}`, value: property, url: base }]);
const events = `${base}/app/${manager.business}/events`;
const theme = (page, t) => page.evaluate((v) => localStorage.setItem("fbhub-theme", v), t);

// 1. Set-up: the form and the websites.
await staff.goto(`${events}/settings/online`);
await staff.getByLabel("Take enquiries online").check();
await staff.getByLabel("Privacy notice link").fill("http://hotel.test");
await staff.getByRole("button", { name: "Save the form" }).click();
await staff.getByText("The privacy notice link must start with https://").first().waitFor();
await staff.getByLabel("Privacy notice link").fill("https://www.hotel.test/privacy");
await staff.getByRole("button", { name: "Save the form" }).click();
await staff.getByText("Saved. The form is on.").first().waitFor();
await staff.getByLabel("Website addresses").fill("hotel.test");
await staff.getByLabel("Add each address with and without www").check();
await staff.getByRole("button", { name: "Save websites" }).click();
await staff.getByText("Websites saved.").first().waitFor();
await staff.reload();
const code = (label) => staff.getByLabel(label, { exact: true }).inputValue();
const codes = {
  script: await code("Form in the page"),
  frame: await code("Form in a fixed box"),
  button: await code("Button"),
};
await look(staff, "set-up");
await shot(staff, "setup");

// 2. The websites. Each page holds exactly the code the manager copies.
async function visit(site, body, width = 1280) {
  const visitor = await browser.newContext({ viewport: { width, height: 900 } });
  visitor.setDefaultTimeout(12_000);
  await visitor.route(/^https:\/\/www\.(hotel|other)\.test\//, (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Website</title><h1>Our events</h1>${body}</html>`,
    }),
  );
  const page = await visitor.newPage();
  const refused = [];
  page.on("console", (m) => /frame/i.test(m.text()) && refused.push(m.text()));
  await page.goto(`${site}/events`);
  return { visitor, page, refused };
}
const run = Date.now();
const soon = new Date(run + 90 * 86_400_000).toISOString().slice(0, 10);
const button = (where) => where.getByRole("button", { name: "Send enquiry" });
async function fill(where, who, rest = {}) {
  await where.getByLabel("Type of event").selectOption(rest.type ?? "party");
  await where.getByLabel("Number of guests").fill(rest.guests ?? "60");
  await where.getByLabel("Date you would like").fill(rest.date ?? soon);
  await where.getByLabel("Name", { exact: true }).fill(rest.name ?? "Sam Hill");
  await where.getByLabel("Email").fill(`${who}.${run}@example.com`);
  await where.getByLabel("Phone").fill("020 7946 0002");
  if (rest.message) await where.getByLabel("Message (optional)").fill(rest.message);
}
async function send(where) {
  await button(where).click();
  await where.getByRole("heading", { name: "Enquiry sent" }).waitFor({ timeout: 30_000 });
  return (await where.locator("dd").first().textContent()).trim();
}

const visits = await Promise.all([
  (async () => {
    const { page, visitor } = await visit(LISTED, codes.script);
    const form = page.frameLocator("iframe");
    await button(form).waitFor();
    await page.waitForTimeout(500);
    const tall = await page.evaluate(() => document.querySelector("iframe").offsetHeight);
    const inner = await page.frames()[1].evaluate(() => document.documentElement.scrollHeight);
    check("the frame is as tall as its content", tall !== 700 && Math.abs(tall - inner) <= 2);
    await shot(page, "website-script");
    await fill(form, "sam", {
      message: `<img src=x onerror="document.title='hacked'"> & "quotes"\nSecond line`,
    });
    const ref = await send(form);
    check("a visitor sends an enquiry inside the website", /^EV-/.test(ref), ref);
    check("no cookies are set", (await visitor.cookies()).length === 0);
    await shot(page, "website-sent");
    return ref;
  })(),
  (async () => {
    const { page } = await visit(LISTED, codes.frame, 360);
    await button(page.frameLocator("iframe")).waitFor();
    const wide = await page
      .frames()[1]
      .evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check("the fixed box works on a phone", wide <= 0, `${wide}px`);
    const other = await visit(UNLISTED, codes.frame);
    await other.page.waitForTimeout(2000);
    check(
      "an unlisted website shows nothing",
      (await button(other.page.frameLocator("iframe")).count()) === 0 &&
        other.refused.some((m) => /frame-ancestors/.test(m)),
    );
  })(),
  (async () => {
    const shop = await visit(UNLISTED, codes.button);
    const [tab] = await Promise.all([
      shop.visitor.waitForEvent("page"),
      shop.page.getByRole("link", { name: "Ask about an event" }).click(),
    ]);
    await button(tab).click();
    await tab.getByText("Choose the type of event.").waitFor();
    check(
      "a mistake takes the visitor to the first field",
      (await tab.evaluate(() => document.activeElement?.name)) === "eventType",
    );
    await fill(tab, "alex", { name: "Alex Wood", guests: "900" });
    return send(tab);
  })(),
  (async () => {
    const own = await browser.newContext({
      viewport: { width: 360, height: 800 },
      bypassCSP: true,
    });
    const page = await own.newPage();
    await page.goto(`${base}/enquire/${slug}`);
    await button(page).waitFor();
    await look(page, "visitor's page on a phone");
    await shot(page, "page-360");
    await page.setViewportSize({ width: 1280, height: 900 });
    await shot(page, "page-1280");
    await fill(page, "robin", { name: "Robin Reed" });
    const ref = await send(page);
    await look(page, "after sending");
    await page.goto(`${base}/enquire/not-a-page`);
    await page.getByText("This venue is not taking enquiries online").waitFor();
    return ref;
  })(),
]);
const [sam, , alex, robin] = visits;

// 3. The form is switched off while someone is typing.
const late = await (await browser.newContext()).newPage();
await late.goto(`${base}/enquire/${slug}`);
await fill(late, "late");
sql(`update public.ev_online_settings set enabled = false where slug = '${slug}'`);
await late.setViewportSize({ width: 360, height: 700 });
await button(late).click();
await late.getByText("Online enquiries have closed. Please call").waitFor({ timeout: 30_000 });
check(
  "a form switched off while typing says so, in view on a phone",
  await late.getByText("Online enquiries have closed. Please call").evaluate((e) => {
    const r = e.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight;
  }),
);
await staff.goto(`${events}/enquiries`);
await staff.locator("#main").getByText("The website form is off").first().waitFor();
sql(`update public.ev_online_settings set enabled = true where slug = '${slug}'`);

// 4. The manager answers.
for (const [w, h, t] of [
  [1440, 950, "light"],
  [1440, 950, "dark"],
  [360, 800, "light"],
  [360, 800, "dark"],
]) {
  await staff.setViewportSize({ width: w, height: h });
  await theme(staff, t);
  await staff.goto(`${events}/enquiries`);
  await staff
    .getByRole("link", { name: /Start a booking/ })
    .first()
    .waitFor();
  await look(staff, `Enquiries ${w} ${t}`);
  await shot(staff, `enquiries-${w}-${t}`);
}
await staff.setViewportSize({ width: 1440, height: 950 });
await theme(staff, "light");
await staff.goto(`${events}/enquiries`);
const row = (text) =>
  staff
    .locator("li")
    .filter({ has: staff.locator("details") })
    .filter({ hasText: text });
check(
  "a party too big for every room says so",
  /None big enough/.test(await row(alex).innerText()),
);
await row(sam).locator("summary").click();
check(
  "a message is shown as plain text",
  (await row(sam).innerText()).includes("<img src=x") && (await staff.title()) !== "hacked",
);
await look(staff, "an open enquiry");
await shot(staff, "enquiry-open", false);

await row(alex).locator("summary").click();
await row(alex)
  .getByRole("button", { name: /Decline/ })
  .click();
await row(alex).waitFor({ state: "detached" });
await row(robin).locator("summary").click();
await row(robin)
  .getByRole("button", { name: /Mark as spam/ })
  .click();
await row(robin).waitFor({ state: "detached" });
await staff.goto(`${events}/enquiries?view=spam`);
await row(robin).locator("summary").click();
await row(robin)
  .getByRole("button", { name: /Move back to new/ })
  .click();
await row(robin).waitFor({ state: "detached" });
check("declined, spam and back to new work", true);

// Two managers open the same enquiry: only the first booking is made.
const enquiry = sql(`select id from public.ev_enquiries where ref = '${sam}'`);
const second = await context.newPage();
await Promise.all([staff, second].map((p) => p.goto(`${events}/new?enquiry=${enquiry}`)));
check("the booking is filled in", (await staff.inputValue('[name="contactName"]')) === "Sam Hill");
check(
  "its title does not name the person",
  !(await staff.inputValue('[name="title"]')).includes("Sam"),
);
await look(staff, "Start a booking");
await shot(staff, "start-booking");
const save = (p) => p.locator("main form").last().locator('button[type="submit"]').last().click();
await save(staff);
await staff.waitForURL(/events\/[0-9a-f-]{36}/);
await save(second);
await second.getByRole("alert").first().waitFor();
check(
  "one enquiry makes one booking",
  sql(`select count(*) from public.ev_events where created_at > to_timestamp(${run / 1000})`) ===
    "1",
  await second.getByRole("alert").first().innerText(),
);
console.log(
  "note  the second manager reads:",
  (await second.getByRole("alert").first().innerText()).trim(),
);
await staff.goto(`${events}/new?enquiry=${enquiry}`);
await staff.waitForURL(/\/events\/enquiries/);
await staff.locator("#main").getByText("That enquiry has already been answered").first().waitFor();
// A reminder opens the enquiry's own property, whichever one is open.
const [elsewhere] = sql(
  `select id from public.locations where organisation_id = '${org}' and id <> '${property}' limit 1`,
).split("\n");
await context.addCookies([{ name: `fbhub-property-${org}`, value: elsewhere, url: base }]);
await staff.goto(`${events}/enquiries?at=${property}`);
check("a reminder shows the enquiry's own property", (await row("Ash Pryce").count()) === 1);
await row("Ash Pryce")
  .getByRole("link", { name: /Start a booking/ })
  .click();
await staff.waitForURL(/new\?enquiry/);
check("and books it there", (await staff.inputValue('[name="locationId"]')) === property);
await context.addCookies([{ name: `fbhub-property-${org}`, value: property, url: base }]);
await staff.goto(`${events}/enquiries?view=answered`);
await row(sam)
  .getByRole("link", { name: /Open booking/ })
  .waitFor();
await look(staff, "Answered");
await shot(staff, "answered");
await staff.goto(`${base}/app/${manager.business}/reports/summary?tab=costs`);
await staff.getByText("Enquiries by month").first().waitFor({ state: "attached" });
await look(staff, "Report");
await shot(staff, "report");

await browser.close();
console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exit(failed ? 1 : 0);
