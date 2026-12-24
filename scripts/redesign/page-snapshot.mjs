#!/usr/bin/env node
// Records what every signed-in page offers on the LOCAL test copy, so a clean-up can prove that it
// lost nothing (plan 2026-12-23, Task 10): links, buttons, form fields and sentences, also inside
// closed rows, menus and tabs that are in the page; the number of boxes; and the page height.
//
//   node scripts/redesign/page-snapshot.mjs <out.json> --users owner,staff [--from before.json]
//        [--only /spa,/stock] [--shots <folder>] [--width 1440]
//   node scripts/redesign/page-snapshot.mjs --compare before.json after.json [--only /spa]
//
// The second run uses the same addresses as the first (--from), so records match one to one.
// "LOST EVERYWHERE" means that no page that the person can open has the control any more.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    compare: { type: "boolean" },
    users: { type: "string", default: "owner,kitchen-manager,spa-manager,staff" },
    from: { type: "string" },
    only: { type: "string" },
    shots: { type: "string" },
    width: { type: "string", default: "1440" },
    open: { type: "boolean" }, // also follow links that open a form, tab or row on the same page
  },
});
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const wanted = (route) =>
  !o.only || o.only.split(",").some((p) => route === p || route.startsWith(`${p}/`));

if (o.compare) {
  const [a, b] = positionals.map(read);
  let lost = 0;
  let boxes = [0, 0];
  for (const user of Object.keys(b)) {
    const all = { controls: new Set(), fields: new Set(), text: new Set() };
    for (const r of Object.values(b[user]))
      for (const k of Object.keys(all)) for (const x of r[k] ?? []) all[k].add(x);
    const reached = new Set([...all.controls].map((x) => x.split(" → ")[1]).filter(Boolean));
    for (const [route, was] of Object.entries(a[user] ?? {})) {
      const now = b[user][route];
      if (!wanted(route) || !now) continue;
      boxes = [boxes[0] + was.boxes, boxes[1] + now.boxes];
      const lines = [];
      if (was.at !== now.at) lines.push(`address ${was.at} → ${now.at}`);
      for (const k of Object.keys(all)) {
        const gone = was[k].filter((x) => !now[k].includes(x));
        for (const x of gone) {
          if (all[k].has(x)) continue;
          // A link is lost when nothing leads to its address any more; words in a row may change,
          // and "go to the list below" links go with the list itself.
          const to = x.split(" → ")[1];
          if (k === "controls" && to && (to.startsWith("#") || reached.has(to))) continue;
          lost++;
          lines.push(`LOST EVERYWHERE ${k}: ${x}`);
        }
        if (k === "text") continue;
        const moved = gone.filter((x) => all[k].has(x) && !x.includes("$ACTION"));
        const added = now[k].filter((x) => !was[k].includes(x) && !x.includes(":id"));
        if (moved.length) lines.push(`not here, still elsewhere (${k}): ${moved.join(" | ")}`);
        if (added.length) lines.push(`new here (${k}): ${added.join(" | ")}`);
      }
      const size = `boxes ${was.boxes}→${now.boxes}, height ${was.height}→${now.height}, main buttons ${was.primary}→${now.primary}`;
      if (lines.length) console.log(`${user} ${route} (${size})\n  ${lines.join("\n  ")}`);
      else console.log(`${user} ${route} same controls (${size})`);
    }
  }
  console.log(`${lost} lost everywhere; boxes ${boxes[0]} → ${boxes[1]}`);
  process.exit(lost ? 1 : 0);
}

const runDir = process.env.LOCAL_APP_RUN_DIR ?? `${process.env.TAVENTRA_DB_DIR}-app`;
const people = read(path.join(runDir, "users.json"));
const base = `http://localhost:${process.env.LOCAL_APP_PORT ?? 3100}`;
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("@playwright/test"));
}
const routes = [];
(function walk(dir, route) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory() && !f.name.startsWith("_")) walk(`${dir}/${f.name}`, `${route}/${f.name}`);
    else if (f.name === "page.tsx") routes.push(route);
  }
})("src/app/app/[orgSlug]", "");
const before = o.from ? read(o.from) : null;

const measure = () => {
  const norm = (s) =>
    (s ?? "")
      .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")
      .replace(/\d+/g, "#")
      .replace(/\s+/g, " ")
      .trim();
  const seen = (e) => e.checkVisibility() && e.getBoundingClientRect().width > 0;
  const main = document.querySelector("main") ?? document.body;
  const nameOf = (el) => {
    const by = el.getAttribute("aria-labelledby");
    if (by)
      return by
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ");
    return el.getAttribute("aria-label") || el.textContent || el.getAttribute("title");
  };
  const uniq = (list) => [...new Set(list.filter(Boolean))].sort();
  const controls = uniq(
    [...main.querySelectorAll("a[href], button, summary")].map((el) => {
      const href = el.getAttribute("href");
      return `${href ? "link" : "button"}:${norm(nameOf(el))}${href ? ` → ${norm(href.split("?")[0])}` : ""}`;
    }),
  );
  const fields = uniq(
    [...main.querySelectorAll("input[name], select[name], textarea[name]")].map(
      (el) => `${el.tagName.toLowerCase()}:${norm(el.name)}:${el.type}`,
    ),
  );
  // Whole sentences only: they hold the safety, allergen, legal and permission wording.
  const text = uniq(
    [...main.querySelectorAll("p, li, dd, td, small")]
      .filter((e) => !e.querySelector("p, li, dd, td"))
      .flatMap((e) => norm(e.textContent).split(/(?<=[.!?])\s+/))
      .filter((s) => /[.!?]$/.test(s) && s.split(" ").length > 4),
  );
  const boxes = [...main.querySelectorAll("div,section,article,li,a,form,details,ul,ol")].filter(
    (e) => {
      if (!seen(e) || e.closest("table,svg,[role=grid]")) return false;
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return (
        parseFloat(s.borderTopLeftRadius) >= 10 &&
        r.width >= 150 &&
        r.height >= 60 &&
        (parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== "none")
      );
    },
  ).length;
  const primary = [...main.querySelectorAll("a,button")].filter(
    (e) => seen(e) && /(^|\s)bg-cta(\s|$)/.test(e.className),
  ).length;
  return {
    title: norm(document.querySelector("h1")?.textContent),
    controls,
    fields,
    text,
    boxes,
    primary,
    tabRows: [...main.querySelectorAll("nav,[role=tablist]")].filter(seen).length,
    height: document.documentElement.scrollHeight,
    over: document.documentElement.scrollWidth - innerWidth,
    links: [...document.querySelectorAll("a[href]")].map((a) => new URL(a.href).pathname),
    opens: [...main.querySelectorAll("a[href]:not([download])")]
      .map((a) => new URL(a.href))
      .filter((u) => u.origin === location.origin && u.pathname === location.pathname && u.search)
      .map((u) => u.pathname + u.search)
      // Lists that choose what the page shows ("Report", "View"), but not people or places.
      .concat(
        [...main.querySelectorAll("form:not([method=post]) select")]
          .filter((e) => /^(report|view|tab)$/.test(e.name))
          .flatMap((e) =>
            [...e.options].map(
              (x) => `${location.pathname}?${e.name}=${encodeURIComponent(x.value)}`,
            ),
          ),
      ),
  };
};

const browser = await chromium.launch();
const result = {};
await Promise.all(
  o.users.split(",").map(async (key) => {
    const person = people.find((p) => p.key === key);
    const context = await browser.newContext({
      viewport: { width: Number(o.width), height: 900 },
      locale: "en-GB",
      timezoneId: "Europe/London",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
    await page.goto(`${base}/sign-in`);
    await page.locator('input[name="email"]').fill(person.email);
    await page.locator('input[name="password"]').fill(person.password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
    const app = `/app/${person.business}`;
    const found = new Set();
    const rows = (result[key] = {});
    const opened = new Set();
    const visit = async (route, at, depth = 0) => {
      errors.length = 0;
      const response = await page.goto(base + app + at, { waitUntil: "load" }).catch(() => null);
      await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
      const { links, opens, ...r } = await page.evaluate(measure);
      links.forEach((l) => found.add(l));
      rows[route] = {
        asked: at,
        at: new URL(page.url()).pathname.replace(app, ""),
        status: response?.status(),
        errors: [...errors],
        ...r,
      };
      if (o.shots) {
        fs.mkdirSync(o.shots, { recursive: true });
        const name = `${key}-${o.width}${route.replaceAll(/[^a-zA-Z0-9]+/g, "-") || "-home"}.png`;
        await page.screenshot({ path: path.join(o.shots, name), fullPage: true }).catch(() => {});
      }
      if (!o.open || depth > 3) return;
      for (const href of opens) {
        // One of each kind: ids, dates and numbers are the same kind of row.
        const kind = href
          .replace(app, "")
          .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")
          .replace(/\d+/g, "#");
        if (opened.has(kind)) continue;
        opened.add(kind);
        await visit(
          `${route.split(" ?")[0]} ?${kind.split("?")[1]}`,
          href.replace(app, ""),
          depth + 1,
        );
      }
    };
    if (before) {
      for (const [route, r] of Object.entries(before[key] ?? {}))
        if (wanted(route)) await visit(route, r.asked);
      return context.close();
    }
    const fixed = routes.filter((r) => !r.includes("["));
    for (const r of fixed) if (wanted(r)) await visit(r, r);
    let left = routes.filter((r) => r.includes("[") && wanted(r));
    for (let pass = 0; pass < 3 && left.length; pass++) {
      const next = [];
      for (const r of left) {
        const match = new RegExp(`^${app}${r.replace(/\[[^\]]+\]/g, "[^/]+")}$`);
        const at = [...found].find((h) => match.test(h) && !fixed.includes(h.replace(app, "")));
        if (at) await visit(r, at.replace(app, ""));
        else next.push(r);
      }
      left = next;
    }
    if (left.length) console.log(`${key}: no record found for ${left.join(" ")}`);
    await context.close();
  }),
);
await browser.close();
fs.writeFileSync(positionals[0], JSON.stringify(result, null, 1));
for (const [user, rows] of Object.entries(result)) {
  const list = Object.entries(rows);
  const bad = list.filter(([, r]) => r.status !== 200 || r.errors.length || r.over > 0);
  console.log(`${user}: ${list.length} pages, ${list.reduce((n, [, r]) => n + r.boxes, 0)} boxes`);
  for (const [route, r] of bad)
    console.log(`  ${route} status ${r.status} over ${r.over} ${r.errors.join("; ")}`);
}
