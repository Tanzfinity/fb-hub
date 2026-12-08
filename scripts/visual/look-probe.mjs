// Records the current look as computed styles (read-only): fonts, colours, radii of the shell and shared
// components, on the Overview and one settings page, light and dark, desktop and phone.
// Usage: DEMO_PW_FILE=<file> node scripts/visual/look-probe.mjs --base http://localhost:3000 --org oakmere-demo --out <file.json>
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const base = arg("base", "http://localhost:3000");
const org = arg("org", "oakmere-demo");
const out = arg("out");
if (!out || !process.env.DEMO_PW_FILE) throw new Error("--out and DEMO_PW_FILE are required");
const password = readFileSync(process.env.DEMO_PW_FILE, "utf8").trim();

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "en-GB",
  deviceScaleFactor: 1,
});
const p = await ctx.newPage();
await p.goto(`${base}/sign-in`);
await p.getByLabel("Email address").fill(process.env.DEMO_EMAIL || "demo@fbhub.test");
await p.getByLabel("Password").fill(password);
await p.getByRole("button", { name: /sign in/i }).click();
await p.waitForURL(/\/app\//, { timeout: 180000, waitUntil: "commit" });

const PICK = {
  html: "html",
  body: "body",
  pageFrame: "div[class*='shadow-frame']",
  header: "header",
  headerLogo: "header a[aria-label] img, header a[aria-label] svg",
  tabIdle: "header nav a:not([aria-current]), header nav button",
  tabCurrent: "header nav a[aria-current]",
  h1: "main h1",
  card: "main [data-slot='card']",
  cardTitle: "main [data-slot='card'] h2",
  hero: "main .bg-hero",
  heroValue: "main .bg-hero p span",
  button: "main button[type='submit'], main button",
  field: "main input:not([type='hidden']):not([type='checkbox']), main select, main textarea",
  tableHead: "main table th",
  bottomBar: "nav[aria-label][class*='fixed'], nav[class*='bottom'], body > div nav:last-of-type",
};
const PROPS = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "color",
  "backgroundColor",
  "backgroundImage",
  "borderRadius",
  "borderTopColor",
  "borderTopWidth",
  "boxShadow",
  "width",
  "height",
  "paddingTop",
  "paddingLeft",
];

async function probe(label) {
  return p.evaluate(
    ({ PICK, PROPS, label }) => {
      const res = {
        label,
        vw: innerWidth,
        theme: document.documentElement.dataset.theme || null,
        items: {},
      };
      for (const [name, sel] of Object.entries(PICK)) {
        const el = document.querySelector(sel);
        if (!el) {
          res.items[name] = null;
          continue;
        }
        const cs = getComputedStyle(el);
        const o = { selector: sel, text: (el.textContent || "").trim().slice(0, 40) };
        for (const k of PROPS) o[k] = cs[k];
        res.items[name] = o;
      }
      const root = getComputedStyle(document.documentElement);
      res.tokens = Object.fromEntries(
        [
          "--ground",
          "--background",
          "--radius-sm",
          "--radius-md",
          "--radius-lg",
          "--radius-xl",
          "--radius-button",
          "--font-sans",
          "--hero",
          "--frame",
          "--primary",
          "--accent",
        ].map((k) => [k, root.getPropertyValue(k).trim()]),
      );
      return res;
    },
    { PICK, PROPS, label },
  );
}
async function dark(d) {
  await p.evaluate((v) => {
    document.documentElement.dataset.theme = v ? "dark" : "light";
  }, d);
  await p.waitForTimeout(300);
}

const result = [];
for (const [name, path] of [
  ["overview", ""],
  ["settings", "/settings"],
]) {
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(`${base}/app/${org}${path}`, { waitUntil: "domcontentloaded", timeout: 150000 });
  await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await dark(false);
  result.push({ page: name, ...(await probe("desktop-light")) });
  // Open the first tab that has a menu panel (navigation only) and measure the floating panel.
  const opener = p.locator("header nav button[aria-expanded]").first();
  if (name === "overview" && (await opener.count())) {
    await opener.click();
    await p.waitForTimeout(250);
    result.push({
      page: name,
      label: "desktop-light-open-tab",
      panel: await p.evaluate(() => {
        const ul = document.querySelector("header nav ul[id]:not([hidden])");
        if (!ul) return null;
        const cs = getComputedStyle(ul);
        const r = ul.getBoundingClientRect();
        return {
          borderRadius: cs.borderRadius,
          backgroundColor: cs.backgroundColor,
          boxShadow: cs.boxShadow,
          position: cs.position,
          width: Math.round(r.width),
        };
      }),
    });
    await p.keyboard.press("Escape");
  }
  await dark(true);
  result.push({ page: name, ...(await probe("desktop-dark")) });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(500);
  result.push({ page: name, ...(await probe("phone-dark")) });
  await dark(false);
  result.push({ page: name, ...(await probe("phone-light")) });
}
writeFileSync(out, JSON.stringify(result, null, 1));
await browser.close();
console.log(`wrote ${out}`);
