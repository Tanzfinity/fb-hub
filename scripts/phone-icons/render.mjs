/**
 * Draws the phone's 3D symbols to public/phone-icons/{light,dark}/<key>.webp: transparent, cropped
 * to the drawing, longest side 160 px (240 px for the card-* pictures), at most 12 KB each.
 *
 *   node scripts/phone-icons/render.mjs                    every symbol, light and dark side by side
 *   node scripts/phone-icons/render.mjs --only bell,help   just these
 *   node scripts/phone-icons/render.mjs --sheet out.png    also a contact sheet, on both grounds
 *
 * Uses the project's own Playwright (a browser must be installed), the sharp that comes with
 * Next.js, and the Inter typeface installed on the computer for the few letters in the drawings.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { theme } from "./engine.mjs";
import { icons } from "./icons.mjs";

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next/package.json"))("sharp");
const self = fileURLToPath(import.meta.url);
const out = path.resolve(path.dirname(self), "../../public/phone-icons");
const THEMES = ["light", "dark"];
const MAX_BYTES = 12 * 1024;

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const only = option("--only")?.split(",");
const keys = Object.keys(icons).filter((k) => !only || only.includes(k));

/** The best quality that keeps the file within the limit. */
async function toWebp(png, side) {
  const small = await sharp(png)
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
    .resize({ width: side, height: side, fit: "inside", kernel: "lanczos3" })
    .png()
    .toBuffer();
  for (let quality = 88; quality >= 40; quality -= 6) {
    const file = await sharp(small).webp({ quality, alphaQuality: 90, effort: 6 }).toBuffer();
    if (file.length <= MAX_BYTES) return file;
  }
  throw new Error("A symbol does not fit in 12 KB");
}

async function render(name) {
  theme(name);
  await mkdir(path.join(out, name), { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 520, height: 520 },
      deviceScaleFactor: 1,
    });
    for (const key of keys) {
      const icon = icons[key]();
      const [x0, y0, x1, y1] = icon.b;
      const w = x1 - x0 + 2;
      const h = y1 - y0 + 2;
      const svg = icon
        .svg(500, `${x0 - 1} ${y0 - 1} ${w} ${h}`)
        .replace("<svg", '<svg style="display:block;margin:10px;overflow:visible"');
      await page.setContent(`<body style="margin:0;background:none">${svg}</body>`);
      const png = await page.screenshot({ omitBackground: true });
      const side = key.startsWith("card-") ? 240 : 160;
      await writeFile(path.join(out, name, `${key}.webp`), await toWebp(png, side));
    }
  } finally {
    await browser.close();
  }
}

/** Every symbol at 44 px on the light and the dark tile, at three times the size. */
async function sheet(file) {
  const cell = async (name, key) => {
    const data = (await readFile(path.join(out, name, `${key}.webp`))).toString("base64");
    const px = key.startsWith("card-") ? 74 : 44;
    return `<figure><img style="width:${px}px;height:${px}px" src="data:image/webp;base64,${data}"><figcaption>${key}</figcaption></figure>`;
  };
  const block = async (name, ground, words) =>
    `<div style="background:${ground};color:${words}">${(await Promise.all(keys.map((k) => cell(name, k)))).join("")}</div>`;
  const css =
    "body{margin:0;width:780px;font:9px Inter,sans-serif}div{display:flex;flex-wrap:wrap;padding:10px}figure{margin:0;width:76px;height:74px;text-align:center}figure:has([style*='74px']){width:110px;height:100px}img{object-fit:contain}";
  const html = `<style>${css}</style>${await block("light", "#ffffff", "#3f2434")}${await block("dark", "#2a1d26", "#f8ecee")}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 780, height: 400 },
      deviceScaleFactor: 3,
    });
    await page.setContent(html);
    await page.screenshot({ path: file, fullPage: true });
  } finally {
    await browser.close();
  }
}

const child = option("--theme");
if (child) {
  await render(child);
} else {
  const pass = only ? ["--only", only.join(",")] : [];
  await Promise.all(
    THEMES.map(
      (name) =>
        new Promise((done, fail) =>
          spawn(process.execPath, [self, "--theme", name, ...pass], { stdio: "inherit" }).on(
            "exit",
            (code) => (code === 0 ? done() : fail(new Error(`${name} failed`))),
          ),
        ),
    ),
  );
  const sizes = [];
  for (const name of THEMES)
    for (const file of await readdir(path.join(out, name)))
      sizes.push([(await stat(path.join(out, name, file))).size, `${name}/${file}`]);
  sizes.sort((a, b) => b[0] - a[0]);
  const total = sizes.reduce((sum, [size]) => sum + size, 0);
  console.log(
    `${sizes.length} files, ${(total / 1024).toFixed(0)} KB; largest ${sizes[0][1]}, ${(sizes[0][0] / 1024).toFixed(1)} KB`,
  );
  const file = option("--sheet");
  if (file) await sheet(path.resolve(file));
}
