#!/usr/bin/env node
// Events proposals and contracts from the price list to the organiser's Accept, in a real browser.
// LOCAL TEST ONLY.
//   node scripts/local-app/contract-check.mjs [--shots <folder>] [--axe <axe.min.js>]
// Needs a running local app (start.sh). Runs again: each run makes its own booking. Links are never printed.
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
const browser = await chromium.launch();
const shot = async (page, name) => {
  if (!options.shots) return;
  fs.mkdirSync(options.shots, { recursive: true });
  await page.screenshot({ path: path.join(options.shots, `${name}.png`), fullPage: true });
};
async function look(page, name) {
  await page.waitForTimeout(400); // colours fade for a moment after the theme changes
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
async function signIn(key) {
  const who = people.find((p) => p.key === key);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    bypassCSP: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await page.goto(`${base}/sign-in`);
  await page.locator('input[name="email"]').fill(who.email);
  await page.locator('input[name="password"]').fill(who.password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  return { context, page };
}
const guest = async (link, width = 360) => {
  const context = await browser.newContext({ viewport: { width, height: 800 }, bypassCSP: true });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const asked = [];
  page.on("request", (r) => asked.push(r.url() + JSON.stringify(r.headers())));
  await page.goto(link);
  return { context, page, asked };
};
const themes = [
  [1440, 950, "light"],
  [1440, 950, "dark"],
  [360, 800, "light"],
  [360, 800, "dark"],
];

const [{ context, page: m }, other, team] = await Promise.all([
  signIn("general-manager"),
  signIn("other-business-owner"),
  signIn("bar-manager"),
]);
const [org, property, space] = sql(
  `select e.organisation_id, e.location_id, e.space_id from public.ev_events e
   where e.title = 'Morgan 40th birthday' limit 1`,
).split("|");
await context.addCookies([{ name: `fbhub-property-${org}`, value: property, url: base }]);
const run = Date.now();
const title = `Check ${run}`;
const event = sql(
  `insert into public.ev_events (organisation_id, location_id, space_id, title, event_type, starts_at, ends_at, guests)
   values ('${org}', '${property}', '${space}', '${title}', 'wedding', date_trunc('day', now()) + interval '${200 + (run % 500)} days 12 hours',
     date_trunc('day', now()) + interval '${200 + (run % 500)} days 23 hours', 80) returning id;
   insert into public.ev_event_details (organisation_id, event_id, contact_name, email, deposit_pence)
   select organisation_id, id, 'Sam Hill', 'sam.hill@example.com', 50000 from public.ev_events where title = '${title}'`,
).split("\n")[0];
const events = `${base}/app/oakmere-demo/events`;
const docs = `${events}/${event}/documents`;
const said = (page, text) => page.getByText(text).first().waitFor();

// 1. The price list and the terms.
await m.goto(`${events}/settings/prices`);
const item = `Canapes ${run}`;
const adding = m
  .locator("details")
  .filter({ has: m.locator("summary", { hasText: "Add a price" }) });
await adding.locator("summary").click();
await adding.getByLabel("Name", { exact: true }).fill(item);
await adding.getByLabel("Price including VAT (£)").fill("ten");
await adding.getByRole("button", { name: "Add to the list" }).click();
await said(m, "Enter the price in pounds");
check(
  "a refused price keeps what was typed",
  (await adding.getByLabel("Name", { exact: true }).inputValue()) === item,
);
await adding.getByLabel("Price including VAT (£)").fill("8.50");
await adding.getByRole("button", { name: "Add to the list" }).click();
await m.locator("summary", { hasText: item }).waitFor();
for (const [w, h, t] of themes) {
  await m.setViewportSize({ width: w, height: h });
  await m.evaluate((v) => localStorage.setItem("fbhub-theme", v), t);
  for (const at of ["prices", "contracts"]) {
    await m.goto(`${events}/settings/${at}`);
    await m.waitForLoadState("networkidle");
    await look(m, `${at} ${w} ${t}`);
    await shot(m, `${at}-${w}-${t}`);
  }
}
await m.setViewportSize({ width: 1440, height: 950 });
await m.evaluate(() => localStorage.setItem("fbhub-theme", "light"));
await m.goto(`${events}/settings/contracts`);
await m.getByRole("button", { name: "Add a section" }).click();
await m.getByRole("button", { name: "Save terms" }).click();
await said(m, "needs a heading and some text");
await m
  .getByRole("button", { name: /^Remove section/ })
  .last()
  .click();
await m.getByLabel("Text 3").fill(`Example text, run ${run}.`);
await m.getByRole("button", { name: "Save terms" }).click();
await said(m, /Terms saved as version/);
check("changed terms are saved as a new version", true);

// 2. A proposal, from the booking.
await m.goto(`${events}/${event}?tab=documents`);
await look(m, "tab with nothing yet");
await m.getByRole("link", { name: "Write a proposal" }).click();
await m.waitForURL(/documents\/proposal$/);
check(
  "the client comes from the booking",
  (await m.getByLabel("Client’s full name").inputValue()) === "Sam Hill",
);
check(
  "the deposit comes from the booking",
  (await m.getByLabel("Deposit (£)").inputValue()) === "500.00",
);
const pick = async (name) => {
  const value = await m
    .locator("#doc-pick option", { hasText: name })
    .first()
    .getAttribute("value");
  await m.locator("#doc-pick").selectOption(value);
  await m.getByRole("button", { name: "Add it", exact: true }).click();
};
await pick("Three-course menu");
await pick("Terrace hire");
await m.getByRole("button", { name: "Add an empty line" }).click();
const third = m.locator("fieldset").filter({ has: m.locator("legend", { hasText: /^Line 3$/ }) });
await third.getByLabel("Name", { exact: true }).fill("Midweek discount");
await third.getByLabel("Price each (£)").fill("minus ten");
await m.getByRole("button", { name: "Save and check" }).click();
await said(m, "Line 3 needs a name");
check(
  "a mistake keeps the lines",
  (await third.getByLabel("Name", { exact: true }).inputValue()) === "Midweek discount",
);
await third.getByLabel("Price each (£)").fill("-100");
await said(m, "Total £4,100.00");
for (const [w, h, t] of themes) {
  await m.setViewportSize({ width: w, height: h });
  await m.evaluate((v) => (document.documentElement.dataset.theme = v), t);
  await look(m, `editor ${w} ${t}`);
  await shot(m, `editor-${w}-${t}`);
}
await m.setViewportSize({ width: 1440, height: 950 });
await m.getByRole("button", { name: "Save and check" }).click();
await m.waitForURL(/documents\/proposal\/check$/);
await m.locator("article").getByText("£4,100.00").first().waitFor();
await look(m, "check page");
await shot(m, "check-proposal");
const make = async () => {
  await m.getByRole("button", { name: "Make the link" }).click();
  await said(m, "is ready to send");
  const link = await m.getByRole("textbox", { name: "Private link" }).inputValue();
  const mail = await m.getByRole("link", { name: "Open in my email app" }).getAttribute("href");
  check(
    "the email is ready with the link",
    mail.startsWith("mailto:sam.hill%40example.com?") && decodeURIComponent(mail).includes(link),
  );
  return link;
};
const first = await make();
check(
  "a first version does not say that it replaces one",
  (await m.getByText("The last version is still waiting").count()) === 0,
);
await shot(m, "link-made");
await look(m, "link made");

// 3. The organiser.
const a = await guest(first);
const accept = (g) => g.page.getByRole("button", { name: "Accept", exact: true });
await accept(a).waitFor();
await look(a.page, "organiser's page on a phone");
await shot(a.page, "organiser-360");
await accept(a).click();
await said(a.page, "Type your full name.");
check(
  "a mistake takes the organiser to the name",
  (await a.page.evaluate(() => document.activeElement?.name)) === "name",
);
await a.page.getByLabel("Your full name").fill("Sam Hill");
await a.page.getByLabel(/I have read this proposal/).check();
await accept(a).click();
await a.page.getByText("This proposal is accepted").waitFor({ timeout: 30_000 });
await look(a.page, "accepted");
await shot(a.page, "organiser-accepted");
const secret = first.split("#")[1];
check(
  "the code is never in an address or a header",
  a.asked.length > 3 && !a.asked.some((x) => x.includes(secret)),
);
check("no cookies are set", (await a.context.cookies()).length === 0);
await a.page.setViewportSize({ width: 1280, height: 900 });
await shot(a.page, "organiser-1280");
if (options.shots)
  await a.page.pdf({ path: path.join(options.shots, "organiser.pdf"), format: "A4" });

// 4. Accepted lines go to the function sheet, once.
await m.getByRole("link", { name: "See this version" }).click();
await said(m, "Accepted online by Sam Hill");
await look(m, "accepted version");
await shot(m, "view-accepted");
await m.locator("summary", { hasText: "Copy to the function sheet" }).click();
await m.getByRole("button", { name: "Copy the lines" }).click();
await said(m, "2 lines copied to the function sheet.");
check(
  "the accepted lines are on the function sheet, without the discount",
  sql(
    `select string_agg(description || quantity, ',' order by position) from public.ev_sheet_lines where event_id = '${event}'`,
  ) === "Three-course menu80,Terrace hire1",
);

// 5. A contract starts from the proposal. A newer version stops the older link, even mid-page.
await m.goto(`${docs}/contract`);
await m.waitForLoadState("networkidle"); // the page streams in through a hidden copy
await said(m, "Copied from the proposal");
check(
  "the contract has the proposal's lines",
  (await m.locator("legend", { hasText: /^Line \d$/ }).count()) === 3,
);
const write = async () => {
  await m.goto(`${docs}/contract`);
  await m.getByRole("button", { name: "Save and check" }).click();
  await m.waitForURL(/contract\/check$/);
  await m.getByRole("button", { name: "Make the link" }).waitFor();
};
await write();
const old = await make();
const b = await guest(old, 1280);
await accept(b).waitFor();
await b.page.emulateMedia({ media: "print" });
check(
  "the organiser's printed copy has somewhere to sign and no form",
  (await b.page.getByText("Signature and full name").isVisible()) && !(await accept(b).isVisible()),
);
if (options.shots)
  await b.page.pdf({ path: path.join(options.shots, "organiser.pdf"), format: "A4" });
await b.page.emulateMedia({ media: "screen" });
check(
  "the contract shows the terms",
  (await b.page.locator("article").innerText()).includes(String(run)),
);
await write();
await said(m, "The last version is still waiting");
// a colleague saves the draft after this page was read
sql(
  `update public.ev_document_drafts set updated_at = now(), content = content || '{"notes":"Changed by a colleague"}' where event_id = '${event}' and kind = 'contract'`,
);
await m.getByRole("button", { name: "Make the link" }).click();
await said(m, "This was changed since you opened the page");
check("a draft changed by a colleague is not sent unread", true);
// Two pages left open while the organiser accepts.
const booking = await m.context().newPage();
await booking.goto(`${events}/${event}/edit`);
await booking.locator("#ev-title").filter({ visible: true }).first().waitFor();
await write();
const latest = await make();
await b.page.getByLabel("Your full name").fill("Sam Hill");
await b.page.getByLabel(/I have read this contract/).check();
await accept(b).click();
await b.page.getByText("This contract has been replaced").waitFor({ timeout: 30_000 });
check("a replaced contract cannot be accepted", true);
await shot(b.page, "organiser-replaced");

// 6. The other answers a link can give.
const id = sql(
  `select id from public.ev_documents where event_id = '${event}' and kind = 'contract' order by version desc limit 1`,
);
const c = await guest(latest, 1280);
await accept(c).waitFor();
const reads = async (set, back, words) => {
  sql(`update public.ev_events set ${set} where id = '${event}'`);
  await c.page.reload();
  await said(c.page, words);
  sql(`update public.ev_events set ${back} where id = '${event}'`);
};
await reads(
  "starts_at = starts_at - interval '1 hour'",
  "starts_at = starts_at + interval '1 hour'",
  "This contract can no longer be accepted",
);
await Promise.all(
  [
    ["", "This link is not complete"],
    ["#nonsense", "This link does not work"],
    [`#${"A".repeat(43)}`, "This link does not work"],
  ].map(async ([hash, words]) => {
    const g = await guest(`${base}/event-document${hash}`);
    await said(g.page, words);
    await g.context.close();
  }),
);
check("changed, incomplete and wrong links say so", true);
await m.goto(`${docs}/view/${id}`);
await m.locator("summary", { hasText: "Send the link again" }).click();
await m.getByRole("button", { name: "Make a new link" }).click();
await said(m, "New link ready");
const again = await m.getByRole("textbox", { name: "Private link" }).inputValue();
await c.page.reload();
await said(c.page, "This link does not work");
check("a new link stops the old one", again !== latest);
await c.page.goto("about:blank");
await c.page.goto(again);
await accept(c).waitFor();
await c.page.getByLabel("Your full name").fill("Sam Hill");
await c.page.getByLabel(/I have read this contract/).check();
await accept(c).click();
await c.page.getByText("This contract is accepted").waitFor({ timeout: 30_000 });

// 7. The manager is told; the booking is not confirmed by itself.
await m.goto(`${events}/${event}?tab=documents`);
await said(m, "The contract is accepted. The booking is not confirmed yet.");
for (const [w, h, t] of themes) {
  await m.setViewportSize({ width: w, height: h });
  await m.evaluate((v) => (document.documentElement.dataset.theme = v), t);
  await look(m, `tab ${w} ${t}`);
  await shot(m, `tab-${w}-${t}`);
}
await m.setViewportSize({ width: 1440, height: 950 });
check(
  "the booking keeps its status",
  sql(`select status from public.ev_events where id = '${event}'`) === "enquiry",
);
check(
  "the alert names nobody",
  sql(
    `select count(*) > 0 and bool_and(title || coalesce(body, '') not ilike '%hill%') from public.notifications where link like '%${event}%'`,
  ) === "t",
);

await booking.waitForLoadState("networkidle");
await booking.locator("form:has(input[name=seen]) button[type=submit]").click();
await said(booking, "This event was saved again since you opened this page");
check(
  "a booking form opened earlier does not wipe the accepted price",
  Number(
    sql(`select quoted_total_pence from public.ev_event_details where event_id = '${event}'`),
  ) > 0,
);
await booking.goto(`${events}/${event}/sheet/edit`);
await booking.waitForLoadState("networkidle");
sql(
  `insert into public.ev_sheet_lines (organisation_id, event_id, position, section, description) select organisation_id, id, 150, 'other', 'Added meanwhile' from public.ev_events where id = '${event}'`,
);
await booking.locator("form:has(input[name=seen]) button[type=submit]").click();
await said(booking, "Lines were added to this sheet while you were editing");
check("a function sheet opened earlier does not delete newer lines", true);
await booking.close();

// 8. Withdrawing, and a signature on paper.
await write();
await said(m, "An earlier version is already accepted");
const third2 = await make();
await m.getByRole("link", { name: "See this version" }).click();
await m.locator("summary", { hasText: "Withdraw it" }).click();
await m.getByRole("button", { name: "Withdraw this version" }).click();
await said(m, "You withdrew it");
await m.emulateMedia({ media: "print" });
check(
  "a withdrawn version says so on paper, with nowhere to sign",
  (await m.getByText(/^Withdrawn\. You withdrew it/).isVisible()) &&
    !(await m.getByText("Signature and full name").isVisible()),
);
await m.emulateMedia({ media: "screen" });
const d = await guest(third2);
await said(d.page, "This contract has been withdrawn");
await write();
await make();
await m.getByRole("link", { name: "See this version" }).click();
await m.locator("summary", { hasText: "Signed on paper" }).click();
await m.getByLabel("Date signed").fill(sql("select (now() at time zone 'Europe/London')::date"));
await m.getByRole("button", { name: "Record the signature" }).click();
await said(m, /Signed on paper by Sam Hill/);
check("withdrawing and paper signatures work", true);

// 9. Everyone else.
for (const [who, p] of [
  ["another business", other.page],
  ["a manager who does not run events", team.page],
]) {
  for (const at of [
    `${docs}/contract`,
    `${docs}/contract/check`,
    `${docs}/view/${id}`,
    `${events}/${event}?tab=documents`,
  ]) {
    await p.goto(at);
    await p.waitForLoadState();
    const text = await p.locator("body").innerText();
    check(
      `${who} sees nothing at ${at.split(event)[1]}`,
      !/Sam Hill|£4,100|Write a contract|Make the link/.test(text),
      text.slice(0, 200),
    );
  }
}
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
