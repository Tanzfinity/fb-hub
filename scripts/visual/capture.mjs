// Visual capture for the navy redesign (read-only: navigation only, nothing is submitted).
//
// Command line:
//   DEMO_PW_FILE=<file holding the demo owner's password> \
//   node scripts/visual/capture.mjs --out <folder> [--base http://localhost:3000] [--stage n0] \
//     [--routes scripts/visual/routes.json] [--only 001,047]
//   --out     (required) folder for <id>-<width>-<theme>.png images and check.json.
//   --routes  routes file; defaults to scripts/visual/routes.json next to this script.
//   --only    capture just these route ids (to re-run single failures); results are merged into check.json.
//   DEMO_PW_FILE is read at run time and never printed. DEMO_EMAIL overrides the account (default demo@fbhub.test).
//
// Routes file: a JSON list of { id, route, url, auth, group, rep }.
//   id     unique three-digit string (the image file prefix).
//   route  the Next.js route as in src/app, for reports (for example "[orgSlug]/stock/items/[itemId]").
//   url    the real path to open. Workspace pages use /app/oakmere-demo/...; a dynamic route needs the id of a
//          real Oakmere demo record in that path (look one up in the app; demo record ids are not secrets).
//   auth   true if the page needs the signed-in demo owner; false for public and sign-in pages.
//   group  "workspace" (retried once on not-found or 5xx), or any other label.
//   rep    true to capture dark mode at both widths as well (use for one page per layout family and module).
// To add a route: append an entry with the next free id, set url (with a sample record id if it is dynamic)
// and auth, set rep if it represents a layout family, then run with --only <new id>.
//
// Each route is loaded ONCE (the live database is small). Theme switch and resize happen in place.
// Light 1440 and 390 always; dark 1440 and 390 for rep routes. Also records status, final URL, h1, sideways
// scroll, axe (WCAG 2.2 AA), console errors, structure counts and load time.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const base = arg("base", "http://localhost:3000");
const stage = arg("stage", "n0");
const routesFile = arg("routes", fileURLToPath(new URL("./routes.json", import.meta.url)));
const out = arg("out");
const only = arg("only") ? new Set(arg("only").split(",")) : null;
if (!out) throw new Error("--out is required");
if (!process.env.DEMO_PW_FILE)
  throw new Error("DEMO_PW_FILE must name a file holding the demo password");
const password = readFileSync(process.env.DEMO_PW_FILE, "utf8").trim();
const email = process.env.DEMO_EMAIL || "demo@fbhub.test";

mkdirSync(out, { recursive: true });
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const allRoutes = JSON.parse(readFileSync(routesFile, "utf8"));
const routes = only ? allRoutes.filter((r) => only.has(r.id)) : allRoutes;
const checkFile = `${out}/check.json`;
const results =
  only && existsSync(checkFile) ? JSON.parse(readFileSync(checkFile, "utf8")).results : [];

const browser = await chromium.launch();

async function newContext(state) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "en-GB",
    timezoneId: "Europe/London",
    storageState: state,
    deviceScaleFactor: 1,
  });
  // Light unless a page is switched in place later.
  await ctx.addInitScript(() => {
    try {
      localStorage.removeItem("fbhub-theme");
    } catch {
      /* storage unavailable */
    }
  });
  return ctx;
}

async function signIn() {
  const ctx = await newContext();
  const p = await ctx.newPage();
  await p.goto(`${base}/sign-in`);
  await p.getByLabel("Email address").fill(email);
  await p.getByLabel("Password").fill(password);
  await p.getByRole("button", { name: /sign in/i }).click();
  await p.waitForURL(/\/app\//, { timeout: 180000, waitUntil: "commit" });
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function setTheme(p, dark) {
  await p.evaluate((d) => {
    try {
      if (d) localStorage.setItem("fbhub-theme", "dark");
      else localStorage.removeItem("fbhub-theme");
    } catch {
      /* storage unavailable */
    }
    document.documentElement.dataset.theme = d ? "dark" : "light";
  }, dark);
  await p.waitForTimeout(300);
}

async function measure(p, pg, width, theme) {
  const info = await p.evaluate(() => {
    const q = (s) => document.querySelectorAll(s).length;
    const main = document.querySelector("main") || document.body;
    const inMain = (s) => main.querySelectorAll(s).length;
    return {
      url: location.pathname,
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      h1: document.querySelector("h1")?.textContent?.trim().slice(0, 80) || null,
      structure: {
        table: inMain("table"),
        form: inMain("form"),
        field: inMain("input, select, textarea"),
        button: inMain("button"),
        chart: inMain("svg[role='img'], figure svg"),
        nav: q("nav"),
        main: q("main"),
      },
      height: document.documentElement.scrollHeight,
    };
  });
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ content: AXE });
  const axe = await p.evaluate(async () =>
    (
      await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        resultTypes: ["violations"],
      })
    ).violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
  );
  await p.screenshot({ path: `${out}/${pg.id}-${width}-${theme}.png`, fullPage: true });
  return {
    variant: `${width}-${theme}`,
    width,
    theme,
    finalUrl: info.url,
    overflowX: info.sw > info.cw + 1 ? info.sw - info.cw : 0,
    h1: info.h1,
    structure: info.structure,
    height: info.height,
    axe,
  };
}

async function visit(ctx, pg) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text().slice(0, 160));
    });
    const t0 = Date.now();
    try {
      await p.setViewportSize({ width: 1440, height: 900 });
      const resp = await p.goto(base + pg.url, { waitUntil: "domcontentloaded", timeout: 150000 });
      const status = resp?.status() ?? null;
      await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      const ms = Date.now() - t0;
      const h1 = await p.evaluate(() => document.querySelector("h1")?.textContent || "");
      const notFound = status === 404 || /could not be found|page not found/i.test(h1);
      if ((notFound || (status ?? 0) >= 500) && attempt === 1 && pg.group === "workspace") {
        await p.close();
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      const views = [];
      views.push(await measure(p, pg, 1440, "light"));
      if (pg.rep) {
        await setTheme(p, true);
        views.push(await measure(p, pg, 1440, "dark"));
        await setTheme(p, false);
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(600);
      views.push(await measure(p, pg, 390, "light"));
      if (pg.rep) {
        await setTheme(p, true);
        views.push(await measure(p, pg, 390, "dark"));
      }
      await p.close();
      return {
        id: pg.id,
        route: pg.route,
        url: pg.url,
        group: pg.group,
        rep: !!pg.rep,
        status,
        ms,
        attempt,
        views,
        errors,
      };
    } catch (e) {
      await p.close().catch(() => {});
      if (attempt === 2) {
        return {
          id: pg.id,
          route: pg.route,
          url: pg.url,
          group: pg.group,
          rep: !!pg.rep,
          error: String(e.message).slice(0, 160),
          errors,
        };
      }
    }
  }
}

const state = await signIn();
const auth = await newContext(state);
const anon = await newContext();
for (const pg of routes) {
  const res = await visit(pg.auth ? auth : anon, pg);
  const at = results.findIndex((r) => r.id === pg.id);
  if (at > -1) results[at] = res;
  else results.push(res);
  process.stdout.write(res?.error ? "x" : ".");
  writeFileSync(checkFile, JSON.stringify({ stage, results }, null, 1));
  await new Promise((r) => setTimeout(r, 3000));
}
await browser.close();
console.log(`\n${stage}: ${results.length} routes recorded in ${checkFile}`);
