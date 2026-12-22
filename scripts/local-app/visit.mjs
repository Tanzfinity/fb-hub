#!/usr/bin/env node
// Sign in to the running local app as chosen people and open chosen pages in a real browser.
// LOCAL TEST ONLY.
//   node scripts/local-app/visit.mjs                                   # owner, spa and restaurant managers
//   node scripts/local-app/visit.mjs --users bar-manager,staff --paths ,/rota,/spa
//   options: --shots <folder>  --width 360  --dark  --repeat 3
// Paths are inside the person's business (/app/<business><path>); an empty one is their home.
// Prints the address each page ended on, its heading, time to load and any browser errors.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    users: { type: "string", default: "owner,spa-manager,restaurant-manager" },
    paths: { type: "string", default: ",/rota,/spa,/departments" },
    shots: { type: "string" },
    width: { type: "string", default: "1280" },
    dark: { type: "boolean", default: false },
    repeat: { type: "string", default: "1" },
  },
});
const runDir = process.env.LOCAL_APP_RUN_DIR ?? `${process.env.TAVENTRA_DB_DIR}-app`;
const people = JSON.parse(fs.readFileSync(path.join(runDir, "users.json"), "utf8"));
const base = `http://localhost:${process.env.LOCAL_APP_PORT ?? 3100}`;
// The machine's own Playwright (NODE_PATH) has its browser installed; else the project's.
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("@playwright/test"));
}

const browser = await chromium.launch();
const rows = [];
let failed = false;
for (const key of options.users.split(",")) {
  const person = people.find((p) => p.key === key);
  if (!person)
    throw new Error(`No user "${key}". Choose from: ${people.map((p) => p.key).join(", ")}`);
  // One context each: sign-in cookies belong to "localhost", whatever the port.
  const context = await browser.newContext({
    viewport: { width: Number(options.width), height: 900 },
    colorScheme: options.dark ? "dark" : "light",
  });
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
  rows.push({
    user: key,
    asked: "(after sign-in)",
    landed: new URL(page.url()).pathname,
    status: "",
    heading: await heading(page),
    loadMs: "",
    errors: errors.splice(0).join(" | "),
  });
  for (let n = 0; n < Number(options.repeat); n++)
    for (const target of options.paths.split(",")) {
      const started = performance.now();
      const response = await page.goto(`${base}/app/${person.business}${target}`, {
        waitUntil: "load",
      });
      const loadMs = Math.round(performance.now() - started);
      // Not a failure on its own: a page may keep a request open (for example a "hang" fault).
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      if (response.status() >= 500) failed = true;
      rows.push({
        user: key,
        asked: target || "(home)",
        landed: new URL(page.url()).pathname,
        status: response.status(),
        heading: await heading(page),
        loadMs,
        errors: errors.splice(0).join(" | "),
      });
      if (options.shots && n === 0) {
        fs.mkdirSync(options.shots, { recursive: true });
        const name = `${key}${target.replaceAll(/[^a-z0-9]+/gi, "-") || "-home"}-${options.width}.png`;
        await page.screenshot({ path: path.join(options.shots, name) });
      }
    }
  await context.close();
}
await browser.close();
console.table(rows);
process.exit(failed ? 1 : 0);

async function heading(page) {
  const text = await page
    .locator("h1")
    .first()
    .textContent({ timeout: 5_000 })
    .catch(() => "(none)");
  return text.trim().slice(0, 60);
}
