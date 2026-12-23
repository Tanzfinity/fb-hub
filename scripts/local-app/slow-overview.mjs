#!/usr/bin/env node
// How the Overview opens while the Action Centre is slow, in a real browser. LOCAL TEST ONLY.
//   node scripts/local-app/slow-overview.mjs                 # owner and general manager, 1280 and 360 px
//   options: --ms 20000  --users owner  --widths 1280,360  --shots <folder>  --mode timeout  --json
// Slows (or fails) `action_centre`, opens the Overview and prints when each part was on screen,
// in ms from the start of the page. Fails when the greeting, or any part that does not depend on
// the Action Centre, waited for it. Clears the fault at the end.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    ms: { type: "string", default: "20000" },
    mode: { type: "string", default: "slow" },
    users: { type: "string", default: "owner,general-manager" },
    widths: { type: "string", default: "1280,360" },
    shots: { type: "string" },
    json: { type: "boolean", default: false },
  },
});
const runDir = process.env.LOCAL_APP_RUN_DIR ?? `${process.env.TAVENTRA_DB_DIR}-app`;
const people = JSON.parse(fs.readFileSync(path.join(runDir, "users.json"), "utf8"));
const base = `http://localhost:${process.env.LOCAL_APP_PORT ?? 3100}`;
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("@playwright/test"));
}
const ctl = (...args) => {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "ctl.mjs");
  const run = spawnSync(process.execPath, [file, ...args], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout);
};

/** Parts that depend on the Action Centre: they alone may wait for it. */
const WAITS = /^(Needs you now|Needs you|Open items|Key Priorities)$/;

/** In the page: when the greeting, each heading and the last loading shape came and went. */
function watch() {
  const seen = { headings: {}, h1: null, skeletons: [], shifts: [] };
  window.__overview = seen;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      if (!e.hadRecentInput)
        seen.shifts.push({
          at: Math.round(e.startTime),
          value: e.value,
          moved: e.sources.map((x) => x.node?.className ?? x.node?.nodeName ?? "?").slice(0, 3),
        });
  }).observe({ type: "layout-shift", buffered: true });
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  setInterval(() => {
    const main = document.querySelector("main");
    if (!main) return;
    const at = Math.round(performance.now());
    if (seen.h1 === null && [...main.querySelectorAll("h1")].some(visible)) seen.h1 = at;
    for (const h of main.querySelectorAll("h2")) {
      const name = [...h.childNodes]
        .filter((n) => n.nodeType === 3 || visible(n))
        .map((n) => n.textContent)
        .join("")
        .trim();
      if (visible(h) && !(name in seen.headings)) seen.headings[name] = at;
    }
    const count = [...main.querySelectorAll(".animate-pulse")].filter(visible).length;
    if (seen.skeletons.at(-1)?.count !== count) seen.skeletons.push({ at, count });
  }, 50);
}

const COLUMNS = [
  "user",
  "width",
  "greetingMs",
  "otherCardsMs",
  "everythingMs",
  "shiftOpening",
  "shiftWhenItemsArrive",
  "sideways",
  "waited",
  "errors",
];
const limit = Number(options.ms);
const browser = await chromium.launch();
const results = [];
let bad = false;
try {
  for (const key of options.users.split(",")) {
    const person = people.find((p) => p.key === key);
    if (!person) throw new Error(`No user "${key}".`);
    for (const width of options.widths.split(",").map(Number)) {
      ctl("clear");
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await page.goto(`${base}/sign-in`);
      await page.locator('input[name="email"]').fill(person.email);
      await page.locator('input[name="password"]').fill(person.password);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"), { timeout: 30_000 });
      await page.waitForLoadState("networkidle");

      ctl("fault", "action_centre", options.mode, options.ms);
      errors.length = 0;
      await page.addInitScript(watch);
      const loaded = page.goto(`${base}/app/${person.business}`, { waitUntil: "load" });
      await new Promise((r) => setTimeout(r, Math.min(6_000, limit / 2)));
      const shot = async (when) => {
        if (!options.shots) return;
        fs.mkdirSync(options.shots, { recursive: true });
        const name = `${key}-${width}-${when}.png`;
        await page.screenshot({ path: path.join(options.shots, name), fullPage: true });
      };
      await shot("waiting");
      await loaded;
      await page.waitForTimeout(1_000);
      await shot("done");
      const seen = await page.evaluate(() => ({
        ...window.__overview,
        sideways: document.documentElement.scrollWidth > window.innerWidth,
      }));
      const others = Object.entries(seen.headings).filter(([name]) => !WAITS.test(name));
      const othersMs = Math.max(0, ...others.map(([, at]) => at));
      const allMs = seen.skeletons.findLast((s) => s.count === 0)?.at ?? null;
      const late = seen.h1 === null || seen.h1 >= limit || othersMs >= limit;
      if (late || errors.length) bad = true;
      // The opening is over well before the slowed read can answer.
      const settled = limit / 2;
      const total = (list) => Math.round(list.reduce((n, x) => n + x.value, 0) * 1000) / 1000;
      results.push({
        user: key,
        width,
        greetingMs: seen.h1,
        otherCardsMs: othersMs,
        everythingMs: allMs,
        shiftOpening: total(seen.shifts.filter((x) => x.at < settled)),
        shiftWhenItemsArrive: total(seen.shifts.filter((x) => x.at >= settled)),
        sideways: seen.sideways,
        waited: late ? "YES" : "no",
        errors: errors.join(" | "),
        headings: seen.headings,
        skeletons: seen.skeletons,
        shifts: seen.shifts,
      });
      await context.close();
    }
  }
} finally {
  ctl("clear");
  await browser.close();
}
if (options.json) console.log(JSON.stringify(results, null, 2));
else console.table(results, COLUMNS);
process.exit(bad ? 1 : 0);
