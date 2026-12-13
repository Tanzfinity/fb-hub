#!/usr/bin/env node
// Records every link and button on each signed-in page, so a restyle can prove it kept them all
// (plan 2026-12-13, task L1.5). Compare two snapshots with --compare a.json b.json.
//
// Usage (the app must be running, e.g. `pnpm start`):
//   DEMO_PASSWORD_FILE=/path/to/file node scripts/redesign/controls-snapshot.mjs <out.json> [width]
//   node scripts/redesign/controls-snapshot.mjs --compare before.json after.json
//
// Signs in as the showcase demo owner and only browses. Pages are visited one at a time (the live
// database is small). The password is read from the file and never printed or stored.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

if (process.argv[2] === "--compare") {
  const [a, b] = [process.argv[3], process.argv[4]].map((f) => JSON.parse(readFileSync(f, "utf8")));
  let diffs = 0;
  for (const route of Object.keys(a)) {
    if (!b[route]) {
      console.log(`MISSING PAGE ${route}`);
      diffs++;
      continue;
    }
    if (a[route].error || b[route].error) continue;
    const missing = a[route].controls.filter((c) => !b[route].controls.includes(c));
    const added = b[route].controls.filter((c) => !a[route].controls.includes(c));
    if (missing.length || added.length) {
      diffs++;
      console.log(`${route}\n  - ${missing.join("\n  - ")}\n  + ${added.join("\n  + ")}`);
    }
  }
  console.log(`${diffs} page(s) differ`);
  process.exit(diffs ? 1 : 0);
}

const out = process.argv[2];
const width = Number(process.argv[3] ?? 1440);
const base = process.env.HELP_BASE_URL ?? "http://localhost:3000";
const email = process.env.HELP_DEMO_EMAIL ?? "demo@fbhub.test";
const pwFile = process.env.DEMO_PASSWORD_FILE;
if (!out || !pwFile) {
  console.error(
    "Usage: DEMO_PASSWORD_FILE=… node scripts/redesign/controls-snapshot.mjs <out.json> [width]",
  );
  process.exit(1);
}
const password = readFileSync(pwFile, "utf8").trim();
const routes = JSON.parse(readFileSync("scripts/visual/routes.json", "utf8"))
  .filter((r) => r.auth && r.url.startsWith("/app/"))
  .filter(
    (r) => !process.env.SNAPSHOT_ONLY || process.env.SNAPSHOT_ONLY.split(",").includes(r.url),
  );

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width, height: 900 },
  locale: "en-GB",
  timezoneId: "Europe/London",
});
const page = await context.newPage();
await page.goto(`${base}/sign-in`);
await page.getByLabel("Email address").fill(email);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: /sign in/i }).click();
await page.waitForURL(/\/app\//, { timeout: 60000 });

const result = {};
for (const r of routes) {
  try {
    await page.goto(`${base}${r.url}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    const controls = await page.evaluate(() => {
      // Figures, dates and ids change between runs; the set of controls must not.
      const norm = (s) =>
        s
          .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")
          .replace(/\d+/g, "#")
          .replace(/\s+/g, " ")
          .trim();
      const nameOf = (el) => {
        const by = el.getAttribute("aria-labelledby");
        if (by)
          return by
            .split(" ")
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join(" ");
        return el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "";
      };
      return [...document.querySelectorAll("a[href], button, [role=button], [role=link]")]
        .map((el) => {
          const kind = el.matches("a[href], [role=link]") ? "link" : "button";
          const href = el.getAttribute("href");
          return `${kind}:${norm(nameOf(el))}${href ? ` → ${norm(href.split("?")[0])}` : ""}`;
        })
        .sort();
    });
    result[r.url] = { controls };
  } catch (error) {
    result[r.url] = { error: String(error.message ?? error).split("\n")[0], controls: [] };
  }
  process.stdout.write(".");
}
await browser.close();
writeFileSync(out, JSON.stringify(result, null, 1));
console.log(
  `\n${Object.keys(result).length} pages, ${Object.values(result).filter((r) => r.error).length} errors`,
);
