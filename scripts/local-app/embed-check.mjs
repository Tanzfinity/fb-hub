#!/usr/bin/env node
// Spa online booking on a business's own website, in a real browser. LOCAL TEST ONLY.
//   node scripts/local-app/embed-check.mjs [--shots <folder>]
// Needs a running local app (start.sh). A manager switches online booking on, two made-up websites
// show it (one listed, one not), a guest books, the spa accepts, the guest cancels. The websites
// are answered by the browser itself, so nothing leaves this machine. It can be run again.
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
const base = `http://localhost:${process.env.LOCAL_APP_PORT ?? 3100}`;
const { chromium } = createRequire(import.meta.url)("playwright");
const SLUG = "oakmere-spa";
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

// Therapists on published shifts for the next week, as the rota would have them; earlier guests' limits cleared.
sql(`insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, role_label, status)
  select s.organisation_id, s.location_id, s.department_id, s.membership_id, s.starts_at + d * interval '1 day', s.ends_at + d * interval '1 day', 30, s.role_label, 'published'
  from public.shifts s cross join generate_series(3, 8) d
  where s.role_label = 'Spa Therapist' and s.starts_at::date = (select min(starts_at)::date from public.shifts where role_label = 'Spa Therapist')
    and not exists (select 1 from public.shifts x where x.membership_id = s.membership_id and x.starts_at = s.starts_at + d * interval '1 day');
  update public.shifts set status = 'published', published_at = now() where role_label = 'Spa Therapist' and status = 'draft';
  delete from private.spa_public_slots; -- times are kept for a minute
  update public.spa_treatments set online = true where price_pence > 0;
  update public.spa_packages set online = true;`);

// Chromium stops public websites reaching localhost. That rule cannot apply to the real site, so it
// is off in this test browser; frame-ancestors, sandboxing and cross-origin rules all stay on.
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks"] });
const shot = async (page, name) => {
  if (!options.shots) return;
  fs.mkdirSync(options.shots, { recursive: true });
  await page.screenshot({ path: path.join(options.shots, `${name}.png`), fullPage: true });
};

// 1. The manager sets it up.
const spa = people.find((p) => p.key === "general-manager");
const staff = await (await browser.newContext()).newPage();
staff.setDefaultTimeout(10_000);
await staff.goto(`${base}/sign-in`);
await staff.locator('input[name="email"]').fill(spa.email);
await staff.locator('input[name="password"]').fill(spa.password);
await staff.locator('button[type="submit"]').first().click();
await staff.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
// Work in the property that has the spa, as if chosen in the header.
const [org, property] = sql(
  `select organisation_id, location_id from public.spa_treatments where organisation_id = (select id from public.organisations where slug = '${spa.business}') limit 1`,
).split("|");
await staff.context().addCookies([{ name: `fbhub-property-${org}`, value: property, url: base }]);
await staff.goto(`${base}/app/${spa.business}/spa/setup/online`);
await staff.getByLabel("Take bookings online").check();
await staff.getByLabel("Page name").fill(SLUG);
await staff.getByLabel("Phone for guests").fill("020 7946 0001");
await staff.getByLabel("Privacy notice link").fill("https://www.hotel.test/privacy");
await staff.getByLabel("Booking and cancellation wording").fill("Please arrive 15 minutes early.");
await staff.getByRole("button", { name: "Save booking rules" }).click();
await staff.getByText("Saved. Online booking is on.").first().waitFor();
await staff.getByLabel("Website addresses").fill("hotel.test");
await staff.getByLabel("Add each address with and without www").check();
await staff.getByRole("button", { name: "Save websites" }).click();
await staff.getByText("Websites saved.").first().waitFor();
await staff.reload();
const sites = await staff.getByLabel("Website addresses").inputValue();
check(
  "both www and bare addresses are listed",
  sites === "https://hotel.test\nhttps://www.hotel.test",
  sites,
);
const code = (label) => staff.getByLabel(label, { exact: true }).inputValue();
const codes = {
  script: await code("Booking screen in the page"),
  frame: await code("Booking screen in a fixed box"),
  button: await code("Button"),
};
await shot(staff, "setup");

// 2. The websites. Each page holds exactly the code the manager copies.
async function visit(site, body, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  context.setDefaultTimeout(12_000);
  await context.route(/^https:\/\/www\.(hotel|other)\.test\//, (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Website</title><h1>Our spa</h1>${body}</html>`,
    }),
  );
  const page = await context.newPage();
  const refused = [];
  page.on("console", (m) => /frame/i.test(m.text()) && refused.push(m.text()));
  await page.goto(`${site}/spa`);
  return { context, page, refused };
}
const inFrame = (page) => page.frameLocator("iframe");
const choose = (where) => where.getByRole("button", { name: "Choose Swedish massage" });

async function book(where, email) {
  await choose(where).click();
  // the first day with a free time
  for (let i = 0; i < 9; i++) {
    const time = where
      .getByRole("group", { name: /Morning|Afternoon/ })
      .getByRole("button")
      .first();
    const next = where.getByRole("button", { name: "Try the next day" });
    await time.or(next).first().waitFor();
    if (await time.count()) {
      await time.click();
      break;
    }
    const day = await where.getByText(/No times left on/).textContent();
    await next.click();
    await where.getByText(day).waitFor({ state: "detached" });
  }
  await where.getByLabel("Name").fill("Sam Hill");
  await where.getByLabel("Email").fill(email);
  await where.getByLabel("Phone").fill("020 7946 0002");
  await where.getByRole("button", { name: "Send booking request" }).click();
  await where.getByRole("heading", { name: "Request sent" }).waitFor({ timeout: 30_000 });
  return {
    ref: (await where.locator("dd").first().textContent()).trim(),
    link: await where.getByLabel("Your private link").inputValue(),
  };
}

const run = Date.now();
const listed = await visit(LISTED, codes.script);
await choose(inFrame(listed.page)).waitFor();
await listed.page.waitForTimeout(500);
const heights = await listed.page.evaluate(() => document.querySelector("iframe").offsetHeight);
const inner = await listed.page.frames()[1].evaluate(() => document.documentElement.scrollHeight);
check(
  "the frame is as tall as its content",
  heights !== 700 && Math.abs(heights - inner) <= 2,
  `${heights} and ${inner}`,
);
await shot(listed.page, "website-script");
const first = await book(inFrame(listed.page), `sam.${run}@example.com`);
check("a guest books inside the website (script)", /^SPA-/.test(first.ref), first.ref);
check(
  "the private link keeps its secret after the #",
  new RegExp(`^${base}/book/manage#.{43}$`).test(first.link),
);
check("no cookies are set", (await listed.context.cookies()).length === 0);
await shot(listed.page, "website-done");

const phone = await visit(LISTED, codes.frame, 360);
await choose(inFrame(phone.page)).waitFor();
const wide = await phone.page
  .frames()[1]
  .evaluate(() => document.documentElement.scrollWidth - innerWidth);
check("the fixed box works on a phone with no sideways scroll", wide <= 0, `${wide}px`);

const other = await visit(UNLISTED, codes.frame);
await other.page.waitForTimeout(2000);
check(
  "an unlisted website shows nothing",
  (await choose(inFrame(other.page)).count()) === 0 &&
    other.refused.some((m) => /frame-ancestors/.test(m)),
);

const shop = await visit(UNLISTED, codes.button);
const [tab] = await Promise.all([
  shop.context.waitForEvent("page"),
  shop.page.getByRole("link", { name: "Book now" }).click(),
]);
await choose(tab).waitFor();
const second = await book(tab, `alex.${run}@example.com`);
check("the button opens the booking page from any website", /^SPA-/.test(second.ref));

// A website builder's sandboxed box holding our code (Wix and others put pasted code in one).
for (const [name, sandbox] of [
  ["with allow-same-origin", "allow-scripts allow-forms allow-popups allow-same-origin"],
  ["without allow-same-origin", "allow-scripts allow-forms allow-popups"],
]) {
  const nested = await visit(
    LISTED,
    `<iframe sandbox="${sandbox}" style="width:100%;height:900px" srcdoc="${codes.frame.replaceAll('"', "&quot;")}"></iframe>`,
  );
  const deep = nested.page.frameLocator("iframe").frameLocator("iframe");
  let result = "shows the screen and times";
  try {
    await choose(deep).waitFor({ timeout: 5000 });
    await choose(deep).click();
    await deep
      .getByText(/No times left|Times on/)
      .first()
      .waitFor({ timeout: 5000 });
  } catch {
    result = `does not work (${nested.refused[0]?.slice(0, 90) ?? "no times came back"})`;
  }
  console.log(`note  sandboxed box ${name}: ${result}`);
  await nested.context.close();
}

// 3. The spa answers.
await staff.goto(`${base}/app/${spa.business}/spa/bookings`);
await staff.getByText("Waiting for your answer").first().waitFor();
check(
  "both requests wait for the spa",
  (await staff.getByText(first.ref).count()) > 0 && (await staff.getByText(second.ref).count()) > 0,
);
await shot(staff, "requests");
await staff.getByRole("button", { name: `Accept Sam Hill, ${first.ref}` }).click();
await staff.getByText("Booking accepted.").first().waitFor();
await staff.goto(`${base}/app/${spa.business}/spa/bookings`);
await staff.getByRole("button", { name: `Decline Sam Hill, ${second.ref}` }).click();
await staff.getByText("Booking cancelled.").first().waitFor();

// 4. The guest's own page.
const guest = await (await browser.newContext({ viewport: { width: 360, height: 800 } })).newPage();
await guest.goto(first.link);
await guest.getByText("Booked", { exact: true }).waitFor();
check("the guest sees the spa accepted", true);
await shot(guest, "guest-link");
await guest.getByRole("button", { name: "Cancel booking" }).click();
await guest.getByRole("button", { name: "Yes, cancel it" }).click();
await guest.getByText("You cancelled this booking").waitFor();
check("the guest cancels", true);
await guest.goto(second.link);
await guest.reload();
await guest.getByText("The spa declined or cancelled this booking").waitFor();
check("a declined guest is told", true);
await guest.goto(`${base}/book/manage`);
await guest.getByText("This link is incomplete").waitFor();
await staff.goto(`${base}/app/${spa.business}/spa/bookings/${first.ref}`);
check(
  "staff see that the guest cancelled",
  (await staff.getByText("Cancelled by guest").count()) > 0,
);

await browser.close();
console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exit(failed ? 1 : 0);
