// Puts a reference image and an actual capture next to each other with labels.
// Usage: node scripts/visual/side-by-side.mjs <reference.png> <actual.png> <out.png>
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const [reference, actual, out] = process.argv.slice(2);
if (!reference || !actual || !out) {
  console.error(
    "Usage: node scripts/visual/side-by-side.mjs <reference.png> <actual.png> <out.png>",
  );
  process.exit(1);
}

const mime = (f) => (/\.jpe?g$/i.test(f) ? "image/jpeg" : "image/png");
const uri = (f) => `data:${mime(f)};base64,${readFileSync(f).toString("base64")}`;
const esc = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; padding: 16px; background: #fff; font: 600 16px/1.2 system-ui, sans-serif; color: #102c40; }
  .row { display: flex; gap: 16px; align-items: flex-start; }
  figure { margin: 0; flex: 0 0 auto; }
  figcaption { padding: 0 0 8px; }
  img { display: block; border: 1px solid #b8c4cc; }
</style>
<div class="row">
  <figure><figcaption>Reference: ${esc(basename(reference))}</figcaption><img src="${uri(reference)}"></figure>
  <figure><figcaption>Actual: ${esc(basename(actual))}</figcaption><img src="${uri(actual)}"></figure>
</div>`;

const dir = mkdtempSync(join(tmpdir(), "sbs-"));
const file = join(dir, "sbs.html");
writeFileSync(file, html);
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1000, height: 600 },
  deviceScaleFactor: 1,
});
await page.goto(`file://${file}`);
await page.waitForFunction(() =>
  [...document.images].every((i) => i.complete && i.naturalWidth > 0),
);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(`wrote ${out}`);
