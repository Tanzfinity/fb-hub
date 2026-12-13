#!/usr/bin/env node
// Screenshots ten key pages at 360 and 1440 px in light and dark, checks for sideways
// scrolling and runs axe (WCAG 2.2 AA). Exits non-zero on any sideways scroll or violation.
//
// Usage (the app must be running, for example with `pnpm start`):
//   HELP_DEMO_PASSWORD=... node scripts/ui-check.mjs <outDir>
// Optional: UI_CHECK_WIDTHS=1024 (comma-separated, default 360,1440). UI_CHECK_PAGES=staff/pay,/admin/businesses (comma-separated, relative to
// /app/<org>, or starting with "/" for an absolute path) replaces the default page list.
//
// Signs in as the showcase demo owner and only browses: nothing is saved to the demo.
// The password is never printed or stored.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const axeSource = await readFile(require.resolve("axe-core/axe.min.js"), "utf8");

const base = process.env.HELP_BASE_URL ?? "http://localhost:3000";
const email = process.env.HELP_DEMO_EMAIL ?? "demo@fbhub.test";
// The password comes from HELP_DEMO_PASSWORD_FILE (read here, never printed) or HELP_DEMO_PASSWORD.
const password = process.env.HELP_DEMO_PASSWORD_FILE
  ? readFileSync(process.env.HELP_DEMO_PASSWORD_FILE, "utf8").trim()
  : process.env.HELP_DEMO_PASSWORD;
const org = process.env.HELP_ORG ?? "oakmere-demo";
const outDir = process.argv[2];
if (!password) {
  console.error("Set HELP_DEMO_PASSWORD to the demo account's password.");
  process.exit(1);
}
if (!outDir) {
  console.error("Usage: node scripts/ui-check.mjs <outDir>");
  process.exit(1);
}

const PAGES = [
  "today",
  "actions",
  "rota",
  "food-safety",
  "food-safety/equipment",
  "rota/timesheets",
  "staff",
  "reports",
  "settings",
].map((p) => ({ name: p.replaceAll("/", "-"), url: `${base}/app/${org}/${p}` }));
PAGES.push({ name: "help", url: `${base}/help` });

// UI_CHECK_PAGES (comma-separated) replaces the list above. Paths are relative to
// /app/<org>; a path starting with "/" is used as-is from the base URL.
if (process.env.UI_CHECK_PAGES) {
  PAGES.length = 0;
  for (const p of process.env.UI_CHECK_PAGES.split(",")
    .map((x) => x.trim())
    .filter(Boolean)) {
    PAGES.push({
      name: p.replace(/^\//, "").replaceAll("/", "-") || "home",
      url: p.startsWith("/") ? `${base}${p}` : `${base}/app/${org}/${p}`,
    });
  }
}

// UI_CHECK_WIDTHS (comma-separated pixel widths) replaces the default 360,1440.
const WIDTHS = (process.env.UI_CHECK_WIDTHS ?? "360,1440")
  .split(",")
  .map((w) => Number.parseInt(w.trim(), 10))
  .filter((w) => w > 0);
if (!WIDTHS.length) throw new Error("UI_CHECK_WIDTHS has no valid widths");
const THEMES = ["light", "dark"];

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(500);
}

async function signIn(context) {
  const page = await context.newPage();
  await page.goto(`${base}/sign-in`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/app\//);
  return page;
}

const rows = [];
let failures = 0;
await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: width < 600 ? 800 : 900 },
      deviceScaleFactor: 1,
      locale: "en-GB",
      timezoneId: "Europe/London",
      colorScheme: "light",
    });
    const page = await signIn(context);
    for (const theme of THEMES) {
      for (const target of PAGES) {
        const row = { page: target.name, width, theme, scroll: "", axe: 0, note: "" };
        try {
          await page.goto(target.url, { waitUntil: "domcontentloaded", timeout: 60000 });
          await page.evaluate((t) => {
            try {
              localStorage.setItem("fbhub-theme", t);
            } catch {}
          }, theme);
          await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
          await settle(page);
          await page.screenshot({
            path: path.join(outDir, `${target.name}-${width}-${theme}.png`),
            fullPage: true,
          });
          const dims = await page.evaluate(() => ({
            sw: document.documentElement.scrollWidth,
            iw: window.innerWidth,
          }));
          row.scroll = `${dims.sw}/${dims.iw}`;
          if (dims.sw > dims.iw) {
            row.scroll = `FAIL ${dims.sw}>${dims.iw}`;
            failures++;
          }
          await page.evaluate(axeSource);
          const result = await page.evaluate(() =>
            axe.run(document, {
              runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"],
            }),
          );
          row.axe = result.violations.length;
          if (row.axe > 0) {
            failures++;
            row.note = result.violations.map((v) => `${v.id}(${v.nodes.length})`).join(", ");
          }
        } catch (error) {
          failures++;
          row.scroll = "ERROR";
          row.note = String(error.message ?? error).split("\n")[0];
        }
        rows.push(row);
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
}

console.log("page".padEnd(24), "width", "theme".padEnd(6), "scroll".padEnd(14), "axe", "details");
for (const r of rows) {
  console.log(
    r.page.padEnd(24),
    String(r.width).padEnd(5),
    r.theme.padEnd(6),
    r.scroll.padEnd(14),
    String(r.axe).padEnd(3),
    r.note,
  );
}
console.log(`\n${rows.length} checks, ${failures} failing.`);
process.exit(failures > 0 ? 1 : 0);
