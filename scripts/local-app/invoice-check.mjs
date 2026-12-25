#!/usr/bin/env node
// Event invoices from the first deposit to the final invoice, a credit note and the accountant's files,
// in a real browser.
// LOCAL TEST ONLY.
//   node scripts/local-app/invoice-check.mjs [--shots <folder>] [--axe <axe.min.js>]
// Needs a running local app (start.sh). Runs again: each run makes its own booking.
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
const themes = [
  [1440, 950, "light"],
  [1440, 950, "dark"],
  [360, 800, "light"],
  [360, 800, "dark"],
];
// Somebody whose role has nothing in Events but invoices, as an accounts person would.
const accounts = people.find((p) => p.key === "no-department");
const [org, property, space] = sql(
  `select e.organisation_id, e.location_id, e.space_id from public.ev_events e
   where e.title = 'Morgan 40th birthday' limit 1`,
).split("|");
sql(`insert into public.role_permissions (organisation_id, role_id, permission_key)
     select organisation_id, id, 'events.invoices' from public.roles where organisation_id = '${org}' and name = 'HR & Payroll'
     on conflict do nothing;
     update public.memberships m set role_id = r.id from public.roles r, auth.users u
     where r.organisation_id = '${org}' and r.name = 'HR & Payroll' and u.email = '${accounts.email}'
       and m.user_id = u.id and m.organisation_id = r.organisation_id;`);
const run = Date.now();
const title = `Invoice check ${run}`;
// An accepted contract with a menu for each guest (standard rate) and flowers (zero rate).
const lines = [
  {
    name: "Wedding menu",
    note: "Three courses",
    per_person: true,
    quantity: 80,
    price_pence: 4500,
    vat_bp: 2000,
    total_pence: 360000,
  },
  {
    name: "Table flowers",
    note: null,
    per_person: false,
    quantity: 10,
    price_pence: 1200,
    vat_bp: 0,
    total_pence: 12000,
  },
];
const event = sql(
  `insert into public.ev_events (organisation_id, location_id, space_id, title, event_type, starts_at, ends_at, guests, final_guests)
   values ('${org}', '${property}', '${space}', '${title}', 'wedding', date_trunc('day', now()) + interval '${200 + (run % 500)} days 12 hours',
     date_trunc('day', now()) + interval '${200 + (run % 500)} days 23 hours', 80, 85) returning id;
   insert into public.ev_event_details (organisation_id, event_id, contact_name, email, deposit_pence)
   select organisation_id, id, 'Sam Hill', 'sam.hill@example.com', 50000 from public.ev_events where title = '${title}'`,
).split("\n")[0];
sql(`insert into public.ev_documents (organisation_id, event_id, kind, version, content, fingerprint, valid_until, starts_at, ends_at, location_id,
       accepted_at, accepted_on, accepted_name, accepted_how)
     select e.organisation_id, e.id, 'contract', 1, d.content || '${JSON.stringify({
       client: {
         name: "Sam Hill",
         company: "Hill and Vale Weddings",
         address: "2 Example Road, Oakmere",
       },
       guests: 80,
       minimum: 70,
       lines,
       deposit_pence: 50000,
       deposit_due_on: null,
       payments: [],
     })}'::jsonb, repeat('a', 64), current_date + 14, e.starts_at, e.ends_at, e.location_id, now(), current_date, 'Sam Hill', 'paper'
     from public.ev_events e, (select content from public.ev_documents where organisation_id = '${org}' order by issued_at limit 1) d
     where e.id = '${event}'`);

const [{ context, page: m }, other, bar, acc] = await Promise.all([
  signIn("general-manager"),
  signIn("other-business-owner"),
  signIn("bar-manager"),
  signIn("no-department"),
]);
for (const c of [context, bar.context, acc.context])
  await c.addCookies([{ name: `fbhub-property-${org}`, value: property, url: base }]);
const events = `${base}/app/oakmere-demo/events`;
const write = `${events}/${event}/invoices`;
const said = (page, text) => page.getByText(text).first().waitFor();
// The four sizes and themes side by side, each in its own window with the same sign-in.
const windows = await Promise.all(
  themes.map(async ([width, height, theme]) => {
    const c = await browser.newContext({
      viewport: { width, height },
      bypassCSP: true,
      storageState: await context.storageState(),
    });
    await c.addInitScript((v) => localStorage.setItem("fbhub-theme", v), theme);
    return { page: await c.newPage(), name: `${width} ${theme}` };
  }),
);
const everyLook = (at, name) =>
  Promise.all(
    windows.map(async (w) => {
      await w.page.goto(at);
      await w.page.waitForLoadState("networkidle");
      await look(w.page, `${name} ${w.name}`);
      await shot(w.page, `${name}-${w.name.replace(" ", "-")}`);
    }),
  );
const text = async (page) => {
  await page.waitForLoadState("networkidle");
  return page.locator("main").innerText();
};
const button = (name, page = m) => page.getByRole("button", { name, exact: true });

// 1. The invoice details.
await m.goto(`${events}/settings`);
await m.getByRole("link", { name: /Invoice details/ }).click();
await m.waitForURL(/settings\/invoices/);
check("the prefix is fixed once a number is given", !(await m.getByLabel("Prefix").isEditable()));
await m.getByLabel("Sort code").fill("00-00-0");
await m.getByLabel("Days to pay").fill("10");
await button("Save invoice details").click();
await said(m, "A sort code has 6 digits");
check(
  "a refused form keeps what was typed",
  (await m.getByLabel("Days to pay").inputValue()) === "10",
);
await m.getByLabel("Sort code").fill("00-00-00");
await button("Save invoice details").click();
await said(m, "Invoice details saved.");
await everyLook(`${events}/settings/invoices`, "settings");

// 2. A deposit invoice from the accepted contract.
await m.goto(`${events}/${event}?tab=invoices`);
await everyLook(`${events}/${event}?tab=invoices`, "tab-empty");
await m.getByRole("link", { name: "Write a deposit invoice" }).click();
await m.waitForURL(/invoices\/deposit$/);
check(
  "the deposit is filled in from the contract",
  (await m.getByLabel("Company", { exact: true }).inputValue()) === "Hill and Vale Weddings" &&
    (await m.locator("#inv-l-price-1").inputValue()) === "500.00",
);
await button("Save and check").click();
await said(m, "Choose the VAT rate of line 1.");
check("two rates agreed: the rate is never guessed", true);
await everyLook(`${write}/deposit`, "editor");
await m.locator("#inv-l-vat-1").selectOption("2000");
await button("Save and check").click();
await m.waitForURL(/deposit\/check$/);
let page = await text(m);
check(
  "the check page: no number yet, a demonstration, VAT worked out",
  [
    "Draft: no number yet",
    "Demonstration: not a real invoice",
    "£416.67",
    "£83.33",
    "£500.00",
  ].every((x) => page.includes(x)),
  page.slice(0, 400),
);
await everyLook(`${write}/deposit/check`, "check");
const stale = await context.newPage();
await stale.goto(`${write}/deposit/check`);
await button("Issue the deposit invoice").click();
await m.waitForURL(/issued=1/);
const deposit = m.url().split("?")[0];
await said(m, /OAK-\d+ is issued/);
const number = (await m.title()).split(" ")[0];
check("it has a number, also as the page's title", /^OAK-\d{4}$/.test(number), number);
await button("Issue the deposit invoice", stale).click();
await stale.locator('[role="alert"]').first().waitFor();
check(
  "a second press of Issue makes no second invoice",
  sql(`select count(*) from public.ev_invoices where event_id = '${event}'`) === "1",
);
await stale.close();

// 3. Payments.
const pay = m
  .locator("details")
  .filter({ has: m.locator("summary", { hasText: "Record a payment" }) });
await pay.getByLabel("Amount (£)").fill("200");
await button("Save the payment").click();
await said(m, "£300.00");
await m.goto(deposit);
await pay.locator("summary").click();
await pay.getByLabel("Amount (£)").fill("400");
await button("Save the payment").click();
await m.getByRole("alert").first().waitFor();
check(
  "more than is owed is refused",
  sql(
    `select count(*) from public.ev_invoice_payments p join public.ev_invoices i on i.id = p.invoice_id where i.event_id = '${event}'`,
  ) === "1",
);
check("and what was typed stays", (await pay.getByLabel("Amount (£)").inputValue()) === "400");
await pay.getByLabel("This is more than is owed").check();
await button("Save the payment").click();
await said(m, "£100.00");
await m.goto(deposit);
page = await text(m);
check("paid too much: to refund", page.includes("To refund"));
await everyLook(deposit, "invoice");
await button("Save the refund").click();
await m.locator("main").getByText("Refund of £100.00").waitFor();
await m.goto(deposit);
await m.locator("summary", { hasText: "£400.00, Bank transfer" }).click();
const wrong = m
  .locator("details")
  .filter({ has: m.locator("summary", { hasText: "£400.00, Bank transfer" }) });
await wrong.getByLabel("What was wrong").fill("Typed twice");
await wrong.getByRole("button", { name: "Reverse this entry" }).click();
await m.getByText("Reversed", { exact: true }).waitFor();
check("a wrong entry is reversed and stays on the list", (await text(m)).includes("Typed twice"));

// 4. The final invoice takes the deposit off; it charges the final guests.
await m.goto(`${write}/final`);
check(
  "the final invoice has the agreed lines and the final guests",
  (await m.locator("#inv-l-quantity-1").inputValue()) === "85" &&
    (await m.locator("#inv-l-vat-2").inputValue()) === "0",
);
await button("Save and check").click();
await m.waitForURL(/final\/check$/);
page = await text(m);
check(
  "the deposit is taken off: £3,825.00 + £120.00 - £500.00",
  page.includes(`Less deposit invoice ${number}`) && page.includes("£3,445.00"),
  page.slice(0, 900),
);
await everyLook(`${write}/final/check`, "final-check");
await button("Issue the final invoice").click();
await m.waitForURL(/issued=1/);
const final = m.url().split("?")[0];
await m.emulateMedia({ media: "print" });
await shot(m, "final-print");
check(
  "the printed copy has the invoice and nothing else",
  !(await m.getByText("Record a payment").first().isVisible()) &&
    (await m.getByRole("heading", { name: "VAT invoice" }).isVisible()),
);
await m.emulateMedia({ media: null });

// 5. A credit note, and the order they go in.
await m.goto(deposit);
check(
  "the deposit cannot be credited under a final invoice",
  (await text(m)).includes("Credit the final invoice first"),
);
await m.goto(final);
await m.getByRole("link", { name: "Write a credit note" }).click();
await m.waitForURL(/invoices\/credit\?of=/);
check(
  "the credit note starts with what is left at each rate",
  (await m.locator("#inv-l-price-1").inputValue()) === "3325.00" &&
    (await m.locator("#inv-l-price-2").inputValue()) === "120.00",
);
await m.getByRole("button", { name: "Remove line 2" }).click();
await m.locator("#inv-l-price-1").fill("45");
await button("Save and check").click();
await m.waitForURL(/credit\/check$/);
await said(m, "Write the reason for the credit note.");
check("a credit note needs a reason", !(await button("Issue the credit note").isVisible()));
await m.getByRole("main").getByRole("link", { name: "Change it" }).first().click();
await m.waitForURL(/invoices\/credit$/);
await m.getByLabel("Reason for the credit note").fill("One guest fewer than charged");
await button("Save and check").click();
await m.waitForURL(/credit\/check$/);
await button("Issue the credit note").click();
await m.waitForURL(/issued=1/);
await said(m, "One guest fewer than charged");
await everyLook(m.url().split("?")[0], "credit");
await m.goto(final);
check("the final invoice owes less", (await text(m)).includes("£3,400.00"));

// 6. The list and the accountant's files.
await everyLook(`${events}/invoices`, "list");
await everyLook(`${events}/invoices?view=all`, "list-all");
await everyLook(`${events}/${event}?tab=invoices`, "tab");
const today = sql("select (now() at time zone 'Europe/London')::date");
const file = (what, page = m, from = today) =>
  page.request.get(
    `${events}/invoices/export?file=${what}&location=${property}&from=${from}&to=${today}`,
  );
const invoicesFile = await (await file("invoices")).text();
const paymentsFile = await (await file("payments")).text();
check(
  "the invoices file has the credit note and both rates",
  invoicesFile.includes("Credit note") &&
    invoicesFile.includes(number) &&
    /,0%,120\.00,0\.00,120\.00/.test(invoicesFile),
  invoicesFile.slice(-700),
);
check(
  "the payments file has the refund and the reversed one",
  /Refund.*100\.00/.test(paymentsFile) &&
    /Payment.*400\.00.*\d\d\/\d\d\/\d{4}\r?\n/.test(paymentsFile),
);
check(
  "every download is recorded",
  Number(
    sql(
      `select count(*) from public.audit_logs where organisation_id = '${org}' and to_jsonb(audit_logs)::text like '%event_invoices%'`,
    ),
  ) >= 2,
);
check(
  "a reversed payment says so in the first column",
  /^"?Payment, reversed"?,.*400\.00/m.test(paymentsFile),
);
await m.goto(
  `${events}/invoices/export?file=invoices&location=${property}&from=2099-01-01&to=${today}`,
);
await said(m, "Choose a first and a last day");
check("a period the wrong way round is explained on the page", true);

// 7. The final invoice was paid, and is then credited in full: a new one can be written.
await m.goto(final);
await button("Save the payment").click();
await said(m, "Paid, less refunds");
await m.locator("main").getByText("£3,400.00, Bank transfer").waitFor();
await m.goto(`${write}/credit?of=${final.split("/").pop()}`);
check(
  "a credit note says what it credits",
  (await m.locator("#inv-l-name-1").inputValue()).startsWith(`${title}, `),
);
await m.getByLabel("Reason for the credit note").fill("Wrong menu");
await button("Save and check").click();
await m.waitForURL(/credit\/check$/);
await button("Issue the credit note").click();
await m.waitForURL(/issued=1/);
await m.goto(final);
check(
  "the money left on it: refund it or move it",
  (await text(m)).includes("Moved between invoices"),
);
await everyLook(final, "credited-in-full");
await everyLook(`${events}/${event}?tab=invoices`, "tab-credited");
await m.goto(`${events}/${event}?tab=invoices`);
await m.getByRole("link", { name: "Write the final invoice" }).click();
await m.waitForURL(/invoices\/final$/);
await button("Save and check").click();
await m.waitForURL(/final\/check$/);
await button("Discard this draft").click();
await m.waitForURL(/tab=invoices/);
check(
  "a draft can be discarded",
  !(await text(m)).includes("Not issued yet") &&
    sql(`select count(*) from public.ev_invoice_drafts where event_id = '${event}'`) === "0",
);

// 8. A business that is not VAT registered: VAT is not mentioned, but a credit note of an old invoice has it.
sql(`update public.ev_sales_settings set vat_registered = false where location_id = '${property}';
     update public.ev_invoice_settings set vat_number = null where location_id = '${property}'`);
await m.goto(`${write}/interim`);
check("no VAT rate is asked for", !(await m.getByLabel("VAT rate").count()));
await m.locator("#inv-l-price-1").fill("100");
await button("Save and check").click();
await m.waitForURL(/interim\/check$/);
check(
  "an invoice without a word about VAT",
  !(await m.locator("article").innerText()).includes("VAT"),
);
await everyLook(`${write}/interim/check`, "not-registered");
await m.goto(`${write}/credit?of=${deposit.split("/").pop()}`);
check("the old invoice is credited with its VAT", (await m.getByLabel("VAT rate").count()) > 0);
sql(`update public.ev_sales_settings set vat_registered = true where location_id = '${property}';
     update public.ev_invoice_settings set vat_number = 'GB000000000' where location_id = '${property}'`);
await m.goto(`${write}/interim/check`);
await said(m, "Choose the VAT rate of every line.");
check(
  "registered since: the rate must be chosen",
  !(await button("Issue the part payment invoice").count()),
);

// 9. Other people.
await other.page.goto(final);
check("another business finds nothing", !(await other.page.content()).includes("Hill and Vale"));
check("and gets no file", (await file("invoices", other.page)).status() !== 200);
await bar.page.goto(final);
check(
  "a manager without the permission cannot open it",
  !(await bar.page.content()).includes("Hill and Vale"),
);
check("nor download it", (await file("invoices", bar.page)).status() === 404);
await acc.page.goto(`${events}/invoices?view=all`);
await acc.page.waitForLoadState("networkidle");
check("an accounts person sees the invoices", (await text(acc.page)).includes(number));
await acc.page.goto(`${events}/${event}?tab=documents`);
await acc.page.waitForLoadState("networkidle");
await shot(acc.page, "accounts-documents");
check(
  "reads the contract and cannot change it",
  (await text(acc.page)).includes("Contract") &&
    !(await acc.page.getByRole("link", { name: /Write/ }).count()),
);
await acc.page.goto(`${events}/enquiries`);
await acc.page.waitForLoadState("networkidle");
await shot(acc.page, "accounts-enquiries");
check(
  "reads enquiries without answering them",
  (await acc.page.getByRole("heading", { name: "Enquiries" }).count()) > 0 &&
    !(await acc.page.getByRole("link", { name: "Start a booking" }).count()),
);
await acc.page.goto(`${write}/interim`);
await acc.page.waitForLoadState("networkidle");
check("can write an invoice", await button("Save and check", acc.page).isVisible());
await acc.page.goto(`${events}/${event}`);
await acc.page.waitForLoadState("networkidle");
await shot(acc.page, "accounts-booking");

// Back to the role the test data gave them.
sql(`update public.memberships m set role_id = r.id from public.roles r, auth.users u
     where r.organisation_id = '${org}' and r.name = 'Department Manager' and u.email = '${accounts.email}'
       and m.user_id = u.id and m.organisation_id = r.organisation_id`);
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
