#!/usr/bin/env node
// Card payments for online spa bookings, in a real browser with a pretend Stripe. LOCAL TEST ONLY.
//   node scripts/local-app/pay-check.mjs [--shots <folder>]
// Needs a running local app (start.sh). A manager connects Stripe and chooses what to ask for; guests
// save a card, pay a deposit or pay in full; a page is closed, a card comes too late, a request is
// declined, a fee is charged, refused and refunded. Each screen is checked at 360 and 1280 px, light
// and dark, for sideways scroll and accessibility (axe). Stripe's own pages are answered by the
// browser itself, so nothing leaves this machine. It can be run again.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({ options: { shots: { type: "string" } } });
const db = process.env.TAVENTRA_DB_DIR;
const runDir = process.env.LOCAL_APP_RUN_DIR ?? `${db}-app`;
const people = JSON.parse(fs.readFileSync(path.join(runDir, "users.json"), "utf8"));
const port = Number(process.env.LOCAL_APP_PORT ?? 3100);
const base = `http://localhost:${port}`;
const api = `http://127.0.0.1:${process.env.LOCAL_API_PORT ?? port + 1}`;
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const axe = require.resolve("axe-core/axe.min.js");
const SLUG = "oakmere-spa";

const sql = (text) =>
  execFileSync("bash", ["-c", `source "${db}/env" && psql -tAq -v ON_ERROR_STOP=1`], {
    input: text,
    encoding: "utf8",
  }).trim();
const post = async (url, body) => {
  const res = await fetch(`${api}${url}`, { method: "POST", body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${url}: ${JSON.stringify(json)}`);
  return json;
};
const stripe = (body) => post("/__local/stripe", body);
/** What the database asks for by itself on Supabase: the local one cannot make calls. */
const run = () => post("/functions/v1/spa-pay", { action: "run" });
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${ok || !detail ? "" : `: ${detail}`}`);
};

sql(`insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, role_label, status)
  select s.organisation_id, s.location_id, s.department_id, s.membership_id, s.starts_at + d * interval '1 day', s.ends_at + d * interval '1 day', 30, s.role_label, 'published'
  from public.shifts s cross join generate_series(3, 8) d
  where s.role_label = 'Spa Therapist' and s.starts_at::date = (select min(starts_at)::date from public.shifts where role_label = 'Spa Therapist')
    and not exists (select 1 from public.shifts x where x.membership_id = s.membership_id and x.starts_at = s.starts_at + d * interval '1 day');
  update public.shifts set status = 'published', published_at = now() where role_label = 'Spa Therapist' and status = 'draft';
  delete from private.spa_public_slots;
  update public.spa_treatments set online = true where price_pence > 0;`);

const browser = await chromium.launch();
/** Every size and theme of the screen as it stands: a picture, no sideways scroll, no axe problems. */
async function look(page, name) {
  await page.evaluate(() => document.activeElement?.blur());
  const size = page.viewportSize();
  const problems = [];
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), colorScheme);
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(350);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) problems.push(`${width}/${colorScheme}: ${wide}px too wide`);
      if (!(await page.evaluate(() => "axe" in window)))
        await page.evaluate(fs.readFileSync(axe, "utf8"));
      const found = await page.evaluate(() =>
        window.axe.run(document, {
          runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        }),
      );
      for (const v of found.violations)
        problems.push(`${width}/${colorScheme}: ${v.id} ${v.nodes[0].target}`);
      if (options.shots) {
        fs.mkdirSync(options.shots, { recursive: true });
        await page.screenshot({
          path: path.join(options.shots, `${name}-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
    }
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  await page.setViewportSize(size);
  check(
    `screen "${name}" at 360 and 1280 px, light and dark`,
    !problems.length,
    problems.join("; "),
  );
}
const visitor = async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(12_000);
  await context.route(/^https:\/\/(checkout|connect)\.stripe\.com\//, (r) =>
    r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Stripe</title>Stripe" }),
  );
  return context.newPage();
};

// 1. The manager connects Stripe.
const boss = people.find((p) => p.key === "general-manager");
const staff = await visitor();
await staff.goto(`${base}/sign-in`);
await staff.locator('input[name="email"]').fill(boss.email);
await staff.locator('input[name="password"]').fill(boss.password);
await staff.locator('button[type="submit"]').first().click();
await staff.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
const [org, property] = sql(
  "select organisation_id, location_id from public.spa_treatments limit 1",
).split("|");
await staff.context().addCookies([{ name: `fbhub-property-${org}`, value: property, url: base }]);
sql(`delete from public.spa_payments; delete from private.spa_pay_holds; delete from public.spa_pay_accounts;
  update public.spa_settings set online_pay = 'none', online_pay_set_at = null where location_id = '${property}';`);
const setup = `${base}/app/${boss.business}/spa/setup/online`;
await staff.goto(setup);
await staff.getByLabel("Take bookings online").check();
await staff.getByLabel("Page name").fill(SLUG);
await staff.getByLabel("Phone for guests").fill("020 7946 0001");
await staff.getByLabel("Privacy notice link").fill("https://www.hotel.test/privacy");
await staff.getByLabel("Booking and cancellation wording").fill("Please arrive 15 minutes early.");
await staff.getByLabel("Accept bookings without checking them").check();
await staff.getByRole("button", { name: "Save booking rules" }).click();
await staff.getByText("Saved. Online booking is on.").first().waitFor();
await look(staff, "setup-not-connected");
await staff.getByRole("button", { name: "Connect Stripe" }).click();
await staff.waitForURL(/connect\.stripe\.com/);
await stripe({ do: "account" });
await staff.goto(`${setup}?stripe=back`);
await staff
  .getByText("Stripe is connected and can take cards.")
  .filter({ visible: true })
  .first()
  .waitFor();
check("a manager connects Stripe", true);
await look(staff, "setup-connected");
async function ask(mode, auto) {
  await staff.goto(setup);
  const box = staff.getByLabel("Accept bookings without checking them");
  if ((await box.isChecked()) !== auto) {
    await box.setChecked(auto);
    await staff.getByRole("button", { name: "Save booking rules" }).click();
    await staff.getByText("Saved. Online booking is on.").first().waitFor();
  }
  await staff.getByLabel("What to ask guests for").selectOption(mode);
  await staff.getByRole("button", { name: "Save card payments" }).click();
  await staff.getByText("Card payments saved.").first().waitFor();
}

// 2. A guest books, as far as Stripe's page.
let guests = 0;
async function toStripe(shots) {
  const page = await visitor();
  await page.goto(`${base}/book/${SLUG}`);
  await page.getByRole("button", { name: "Choose Swedish massage" }).click();
  for (let i = 0; i < 9; i++) {
    const time = page
      .getByRole("group", { name: /Morning|Afternoon/ })
      .getByRole("button")
      .first();
    const next = page.getByRole("button", { name: "Try the next day" });
    await time.or(next).first().waitFor();
    if (await time.count()) {
      await time.click();
      break;
    }
    const day = await page.getByText(/No times left on/).textContent();
    await next.click();
    await page.getByText(day).waitFor({ state: "detached" });
  }
  guests++;
  await page.getByLabel("Name").fill("Sam Hill");
  await page.getByLabel("Email").fill(`sam.${Date.now()}@example.com`);
  await page.getByLabel("Phone").fill(`020 7946 ${String(1000 + guests)}`);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const go = page.getByRole("button", { name: "Continue to Stripe" });
  await go.waitFor();
  if (shots) {
    await go.click();
    await page
      .getByText("Please tick the box to agree")
      .filter({ visible: true })
      .first()
      .waitFor();
    check("nothing is held until the guest agrees", !/stripe\.com/.test(page.url()));
    await look(page, `pay-${shots}`);
  }
  await page.getByRole("checkbox").check();
  await go.click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 });
  return { page, session: page.url().split("/").at(-1) };
}
const status = (page, text) => page.getByText(text, { exact: true }).first().waitFor();
const bookingOf = (session) =>
  sql(`select b.ref || '|' || b.id from public.spa_payments p join public.spa_bookings b on b.id = p.booking_id
       where p.stripe_session = '${session}'`).split("|");
/** Puts the visit at another time, as if the guest had booked it so. */
const visitAt = (id, from) =>
  sql(`update public.spa_appointments set ends_at = now() + interval '${from}' + (ends_at - starts_at), starts_at = now() + interval '${from}'
         where booking_id = '${id}';
       alter table public.spa_payments disable trigger spa_payments_fixed;
       update public.spa_payments set agreed_starts_at = now() + interval '${from}' where booking_id = '${id}' and parent_id is null;
       alter table public.spa_payments enable trigger spa_payments_fixed`);
const openBooking = (ref) => staff.goto(`${base}/app/${boss.business}/spa/bookings/${ref}`);
async function paid(kind, { card, tell = true, shots } = {}) {
  const guest = await toStripe(shots);
  const { back } = await stripe({ do: "pay", session: guest.session, card });
  if (tell) await stripe({ do: "tell", session: guest.session });
  await guest.page.goto(back);
  await status(guest.page, kind);
  const [ref, id] = bookingOf(guest.session);
  return { ...guest, back, ref, id };
}
async function money(button, amount, reason, confirm, said) {
  await staff.getByRole("button", { name: button }).click();
  if (amount) await staff.getByLabel("Amount (£)").fill(amount);
  await staff.getByLabel("Reason").fill(reason);
  await staff.getByRole("button", { name: "Review" }).click();
  await staff.getByRole("button", { name: confirm }).waitFor();
  if (said.shot) await look(staff, said.shot);
  await staff.getByRole("button", { name: confirm }).click();
  await staff.getByText(said.text).first().waitFor();
}

// 3. Card guarantee: nothing is taken, then a fee for a no-show.
await ask("guarantee", true);
const kept = await paid("Booked", { shots: "guarantee" });
check("a guest saves a card and is booked", /^SPA-/.test(kept.ref));
await look(kept.page, "guest-guarantee");
await openBooking(kept.ref);
check(
  "no fee can be charged before the visit",
  (await staff.getByRole("button", { name: "Charge a fee" }).count()) === 0,
);
await look(staff, "staff-guarantee");
visitAt(kept.id, "-20 minutes");
await staff.reload();
await staff.getByRole("button", { name: "No-show" }).click();
await staff.getByRole("button", { name: "Charge a fee" }).waitFor();
await staff.getByRole("button", { name: "Charge a fee" }).click();
await staff.getByLabel("Amount (£)").fill("9999");
await staff.getByRole("button", { name: "Review" }).click();
await staff.getByText("Enter an amount within the limit").first().waitFor();
check("a fee above what the guest agreed is stopped", true);
await look(staff, "staff-fee-wrong");
await staff.getByRole("button", { name: "Cancel", exact: true }).click();
await money("Charge a fee", "20.00", "Did not arrive", "Charge £20.00", {
  text: "£20.00 was charged.",
  shot: "staff-fee-ask",
});
await staff.getByRole("button", { name: "Charge a fee" }).waitFor({ state: "detached" });
check("a second fee is not offered", true);
await money("Give a refund", "5.00", "Goodwill", "Refund £5.00", { text: "£5.00 was refunded." });
await staff.reload();
await look(staff, "staff-fee-done");
await kept.page.reload();
await kept.page.getByText("The spa charged £20.00.").filter({ visible: true }).first().waitFor();
await look(kept.page, "guest-fee");
check("the guest sees the fee", true);

// 4. A card that is refused later.
const poor = await paid("Booked", { card: 9995 });
visitAt(poor.id, "-20 minutes");
await openBooking(poor.ref);
await staff.getByRole("button", { name: "No-show" }).click();
await money("Charge a fee", "", "Did not arrive", /^Charge £/, {
  text: "There was not enough money on the card.",
});
check(
  "a refused card is told plainly and can be tried again",
  (await staff.getByRole("button", { name: "Charge a fee" }).count()) === 1,
);
await staff.reload();
await look(staff, "staff-fee-refused");

// Cancelled two hours before: who asked decides whether a fee is possible.
for (const [button, fee] of [
  ["Guest cancelled", 1],
  ["Spa cancels", 0],
]) {
  const late = await paid("Booked");
  visitAt(late.id, "2 hours");
  await openBooking(late.ref);
  await staff.getByRole("button", { name: button }).click();
  await staff.getByRole("button", { name: button }).waitFor({ state: "detached" });
  check(
    `${button}, late: ${fee ? "a" : "no"} fee is possible`,
    (await staff.getByRole("button", { name: "Charge a fee" }).count()) === fee,
  );
  await look(staff, fee ? "staff-guest-cancelled" : "staff-spa-cancels");
}

// 5. Deposit: declined, then cancelled by the guest; both refunded by themselves.
await ask("deposit", false);
const asked = await paid("Waiting for the spa's answer", { shots: "deposit" });
await look(asked.page, "guest-deposit");
await openBooking(asked.ref);
await staff.getByText("If you decline this request").filter({ visible: true }).first().waitFor();
await look(staff, "staff-deposit");
await staff.getByRole("button", { name: "Decline" }).click();
await staff.getByText("Refund of").first().waitFor();
await run();
await asked.page.reload();
await asked.page
  .getByText(/^Refund: £/)
  .filter({ visible: true })
  .first()
  .waitFor();
check("a declined request is refunded in full", true);
await look(asked.page, "guest-declined");

// 6. Paid in full; Stripe's message never comes, so the guest's return settles it. Then a refund.
await ask("full", true);
const all = await paid("Booked", { tell: false, shots: "full" });
check("a lost message from Stripe does not lose the booking", /^SPA-/.test(all.ref));
await openBooking(all.ref);
await staff
  .locator("#main")
  .getByText("Paid by card online")
  .filter({ visible: true })
  .first()
  .waitFor();
await money("Give a refund", "1.50", "Shorter visit", "Refund £1.50", {
  text: "£1.50 was refunded.",
});
await all.page.reload();
await all.page.getByRole("button", { name: "Cancel booking" }).click();
await all.page.getByRole("button", { name: "Yes, cancel it" }).click();
await all.page.getByText("You cancelled this booking").filter({ visible: true }).first().waitFor();
await run();
const total =
  sql(`select sum(amount_pence) filter (where kind = 'full') - sum(amount_pence) filter (where kind = 'refund' and state = 'paid')
  from public.spa_payments where booking_id = '${all.id}'`);
check("a guest who cancels in time gets the rest back, and no more", total === "0", total);

// 7. The guest closes Stripe's page, comes back, goes again, then lets the time go.
const shy = await toStripe();
const link = sql(`select 1 from private.spa_pay_holds where stripe_session = '${shy.session}'`);
const { sessions } = await stripe({ do: "state" });
await shy.page.goto(sessions[shy.session].asked.cancel_url);
await status(shy.page, "Waiting for your card");
await look(shy.page, "guest-waiting");
await shy.page
  .getByRole("button", { name: /Stripe/ })
  .or(shy.page.getByRole("link", { name: /Stripe/ }))
  .first()
  .click();
await shy.page.waitForURL(/checkout\.stripe\.com/);
check(
  "going back opens the same Stripe page",
  link === "1" && shy.page.url().endsWith(shy.session),
);
await shy.page.goto(sessions[shy.session].asked.cancel_url);
await shy.page.getByRole("button", { name: "Let this time go" }).click();
await status(shy.page, "Not booked");
await look(shy.page, "guest-ended");
// ... and still pays on the page that was left open
await stripe({ do: "pay", session: shy.session });
await stripe({ do: "tell", session: shy.session });
await shy.page.reload();
await shy.page.getByText("is being refunded in full").filter({ visible: true }).first().waitFor();
await run();
const after = await stripe({ do: "state" });
const given = after.sessions[shy.session].payment_intent;
check(
  "a card that comes too late is refunded in full",
  Object.values(after.refunds).some(
    (r) => r.payment_intent === given.id && r.amount === given.amount,
  ),
);
await look(shy.page, "guest-too-late");

// Paid in the last minute, and Stripe's message is late: never told "not booked" when the card may have been charged.
const brink = await toStripe();
const { back: brinkBack } = await stripe({ do: "pay", session: brink.session });
sql(
  `update private.spa_pay_holds set hold_until = now() - interval '1 minute' where stripe_session = '${brink.session}'`,
);
await brink.page.goto(brinkBack.replace("?card=done", ""));
await status(brink.page, "Checking your card");
check(
  "a late answer is not called a missed booking",
  (await brink.page.getByText("You have not been booked").count()) === 0,
);
await status(brink.page, "Booked");
check("and the guest is booked by itself", true);

// 8. A bank sends a refund back.
const sent = Object.values(after.refunds).findLast((r) => r.amount === 500);
await stripe({ do: "refund_failed", refund: sent.id });
await openBooking(kept.ref);
await staff.getByText("Not done").first().waitFor();
const told = sql(
  `select count(*) from public.notifications where kind = 'spa.refund_failed' and created_at > now() - interval '5 minutes'`,
);
check("a refund that comes back is shown, and managers are told", Number(told) > 0);

const leaks = sql(`select count(*) from public.audit_logs where entity_type = 'spa_payments'
  and occurred_at > now() - interval '5 minutes' and changes::text ~ '(cus|pm|pi|cs_test|acct)_|"4242"|"9995"'`);
check("the audit log holds no card or Stripe details", leaks === "0", leaks);

await browser.close();
console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exit(failed ? 1 : 0);
