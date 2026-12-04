#!/usr/bin/env node
// Captures the screenshots used by the public Help Centre (/help) from the showcase
// demo business, and records where each highlighted control sits so the guide can
// draw numbered markers over it.
//
// Usage (the app must be running, for example with `pnpm start`):
//   HELP_DEMO_PASSWORD=... node scripts/help-screenshots.mjs [shot-id ...]
//
// The demo password is never stored in the repository. Only fictional demo data
// appears in the images. Nothing is saved to the demo: forms are filled and then
// closed or discarded.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next")] }));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "help");
const manifestPath = path.join(root, "src", "help", "shots.json");

const base = process.env.HELP_BASE_URL ?? "http://localhost:3000";
const email = process.env.HELP_DEMO_EMAIL ?? "demo@fbhub.test";
const password = process.env.HELP_DEMO_PASSWORD;
const org = process.env.HELP_ORG ?? "oakmere-demo";
if (!password) {
  console.error("Set HELP_DEMO_PASSWORD to the demo account's password.");
  process.exit(1);
}

const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

const app = (p = "") => `${base}/app/${org}${p}`;

async function go(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await settle(page);
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(400);
}

/** Puts an element in the middle of the screen, so fixed bars do not cover it. */
async function centre(locator) {
  await locator.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
  await locator.page().waitForTimeout(250);
}

async function chooseProperty(page, name) {
  const select = page.locator("select:visible").filter({ hasText: name }).first();
  const current = await select.evaluate((s) => s.options[s.selectedIndex]?.text ?? "");
  if (current !== name) {
    await select.selectOption({ label: name });
    await page.waitForTimeout(2000);
    await go(page, page.url());
  }
}

/**
 * Each shot: the device, how to get the screen ready, and the controls to mark in
 * the order the guide refers to them (marker 1, 2, 3 …).
 */
const SHOTS = [
  // Guide: find your way around
  {
    id: "nav-overview",
    device: "desktop",
    async prepare(page) {
      await go(page, app());
      await settle(page);
    },
    markers: (page) => [
      page.locator("aside summary").first(),
      page.locator("select:visible").first(),
      page.getByRole("navigation", { name: "Main" }),
      page
        .getByRole("searchbox")
        .or(page.getByPlaceholder(/Search/))
        .first(),
      page
        .getByRole("link", { name: /Notifications/ })
        .or(page.getByRole("button", { name: /Notifications/ }))
        .first(),
    ],
  },
  {
    id: "nav-action-centre",
    device: "desktop",
    async prepare(page) {
      await go(page, app());
      await settle(page);
    },
    markers: (page) => [
      page
        .locator("main a, main div")
        .filter({ hasText: /^Waiting for you/ })
        .last(),
      page.getByRole("heading", { name: "Action Centre" }).locator("xpath=following::a[1]"),
    ],
  },
  {
    id: "nav-account",
    device: "desktop",
    async prepare(page) {
      await go(page, app());
      await settle(page);
    },
    markers: (page) => [
      page
        .getByRole("radiogroup")
        .or(page.getByRole("group").filter({ hasText: "Light" }))
        .first(),
      page.getByRole("link", { name: "Two-step sign-in" }),
      page.locator("aside").getByRole("button", { name: "Sign out" }),
    ],
  },

  // Guide: complete a checklist (phone)
  {
    id: "checklist-list",
    device: "phone",
    async prepare(page) {
      await go(page, app("/checklists"));
      await settle(page);
      await chooseProperty(page, "Oakmere House");
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(250);
    },
    markers: (page) => [
      page.getByRole("navigation").last().getByRole("link", { name: /Tasks/ }),
      page.locator("select:visible").first(),
      page.getByRole("button", { name: "Continue" }).first(),
    ],
  },
  {
    id: "checklist-tick",
    device: "phone",
    async prepare(page) {
      await go(page, app("/checklists"));
      await settle(page);
      await chooseProperty(page, "Oakmere House");
      // Open a checklist that is already in progress; never start a new one.
      await page.getByRole("button", { name: "Continue" }).first().click();
      await page.waitForURL(/\/checklists\/runs\//, { waitUntil: "domcontentloaded" });
      await settle(page);
    },
    markers: (page) => [
      page
        .locator("main")
        .getByText(/^\d+ of \d+ done$/)
        .locator(".."),
      page.getByRole("button", { name: /^Done$/ }).first(),
    ],
  },
  {
    id: "checklist-temperature",
    device: "phone",
    reuse: "checklist-tick",
    async prepare(page) {
      await centre(page.getByText("Walk-in freezer").first());
    },
    markers: (page) => [
      page.locator("input[inputmode=decimal], input[type=number]").nth(1),
      page.getByRole("button", { name: "Record" }).nth(1),
      page.getByText("Outside the safe range").first().locator(".."),
    ],
  },
  {
    id: "checklist-complete",
    device: "phone",
    reuse: "checklist-tick",
    async prepare(page) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(300);
    },
    markers: (page) => [
      page.getByRole("button", { name: /Mark as done/ }).last(),
      page.getByRole("button", { name: /Complete checklist/ }),
    ],
  },

  // Guide: build and publish the rota
  {
    id: "rota-open",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota"));
      await settle(page);
      await chooseProperty(page, "Oakmere Brasserie");
    },
    markers: (page) => [
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Rota & Leave" }),
      page.locator("select:visible").first(),
      page
        .getByRole("link", { name: "Next week" })
        .or(page.getByRole("button", { name: "Next week" }))
        .first(),
      page
        .getByRole("link", { name: "Week", exact: true })
        .or(page.getByRole("button", { name: "Week", exact: true }))
        .first(),
    ],
  },
  {
    id: "rota-add-shift",
    device: "desktop",
    async prepare(page) {
      await go(page, app("/rota"));
      await settle(page);
      await chooseProperty(page, "Oakmere Brasserie");
      const cell = page.getByRole("button", { name: /^Add a shift for Alice Collins on Fri/ });
      await centre(cell);
      await cell.click();
      const dialog = page.getByRole("dialog");
      await dialog.locator("input[type=time]").nth(0).fill("17:00");
      await dialog.locator("input[type=time]").nth(1).fill("22:00");
      await dialog.locator("input[type=time]").nth(1).blur();
      await page.waitForTimeout(200);
    },
    focus: (page) => page.getByRole("dialog"),
    markers: (page) => [
      page.getByRole("dialog").locator("input[type=time]").nth(0),
      page.getByRole("dialog").locator("select").last(),
      page.getByRole("dialog").getByRole("button", { name: "Add shift", exact: true }),
    ],
  },
  {
    id: "rota-unsaved",
    device: "desktop",
    reuse: "rota-add-shift",
    async prepare(page) {
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Add shift", exact: true })
        .click();
      await page.waitForTimeout(500);
    },
    markers: (page) => [
      page
        .getByText("Unsaved", { exact: true })
        .first()
        .locator("xpath=ancestor::*[contains(@class,'rounded')][1]"),
      page.getByRole("button", { name: "Undo" }),
      page.getByRole("button", { name: "Discard" }),
      page.getByRole("button", { name: "Review and save" }),
    ],
  },
  {
    id: "rota-review",
    device: "desktop",
    reuse: "rota-add-shift",
    async prepare(page) {
      await page.getByRole("button", { name: "Review and save" }).click();
      await page
        .getByText("Checking the rota…")
        .waitFor({ state: "detached", timeout: 30000 })
        .catch(() => {});
      const save = page.getByRole("dialog").getByRole("button", { name: "Save changes" });
      for (let i = 0; i < 40 && !(await save.isEnabled().catch(() => false)); i++)
        await page.waitForTimeout(250);
      await page.waitForTimeout(500);
      if (process.env.HELP_DEBUG) console.log(await page.getByRole("dialog").innerText());
    },
    focus: (page) => page.getByRole("dialog"),
    markers: (page) => [
      page.getByRole("dialog").getByRole("button").filter({ hasText: /^Save/ }).last(),
    ],
    // Leave without saving anything.
    async cleanup(page) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      const discard = page.getByRole("button", { name: "Discard" });
      if (await discard.isVisible()) {
        await discard.click();
        const confirm = page.getByRole("dialog").getByRole("button", { name: /Discard/ });
        if (await confirm.isVisible().catch(() => false)) await confirm.click();
      }
    },
  },
  {
    id: "rota-publish",
    device: "desktop",
    async prepare(page) {
      // The first week from today that still has draft shifts.
      await go(page, app("/rota"));
      await settle(page);
      await chooseProperty(page, "Oakmere Brasserie");
      const monday = new Date();
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      for (let i = 0; i < 5; i++) {
        const publish = page.getByRole("button", { name: /^Publish \d+/ });
        if (await publish.isVisible().catch(() => false)) break;
        monday.setDate(monday.getDate() + 7);
        const week = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
        await go(page, app(`/rota?week=${week}`));
      }
      await centre(page.getByRole("button", { name: /^Publish \d+/ }));
    },
    markers: (page) => [page.getByRole("button", { name: /^Publish \d+/ })],
  },
  {
    id: "rota-publish-confirm",
    device: "desktop",
    reuse: "rota-publish",
    async prepare(page) {
      await page.getByRole("button", { name: /^Publish \d+/ }).click();
      await page
        .getByText("Checking the rota…")
        .waitFor({ state: "detached", timeout: 30000 })
        .catch(() => {});
      await page.waitForTimeout(500);
      if (process.env.HELP_DEBUG) console.log(await page.getByRole("dialog").innerText());
    },
    focus: (page) => page.getByRole("dialog"),
    markers: (page) => [
      page.getByRole("dialog").getByRole("checkbox").first(),
      page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }),
    ],
    // Close the window without publishing.
    async cleanup(page) {
      await page.keyboard.press("Escape");
    },
  },
];

async function signIn(browser, device) {
  const context = await browser.newContext({
    ...DEVICES[device],
    locale: "en-GB",
    timezoneId: "Europe/London",
    colorScheme: "light",
  });
  const page = await context.newPage();
  await page.goto(`${base}/sign-in`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/app\//);
  return page;
}

const round = (n) => Math.round(n * 100) / 100;

async function main() {
  const only = new Set(process.argv.slice(2));
  await mkdir(outDir, { recursive: true });
  let manifest = {};
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    manifest = {};
  }

  // en-GB makes time fields show the 24-hour clock.
  const browser = await chromium.launch({
    args: ["--lang=en-GB"],
    env: { ...process.env, LANG: "en_GB.UTF-8", LC_ALL: "en_GB.UTF-8" },
  });
  const pages = {};
  try {
    for (const shot of SHOTS) {
      const wanted = only.size === 0 || only.has(shot.id);
      const feedsWanted = SHOTS.some(
        (s) => s.reuse === shot.id && (only.size === 0 || only.has(s.id)),
      );
      if (!wanted && !feedsWanted) continue;
      if (!shot.reuse) {
        if (pages[shot.device]) await pages[shot.device].context().close();
        const browserPage = await signIn(browser, shot.device);
        pages[shot.device] = browserPage;
      }
      const page = pages[shot.device];
      await shot.prepare(page);
      if (!wanted) continue;

      // The guide shows the product as a customer sees it, without the demo banner.
      await page.addStyleTag({ content: "[data-demo-banner]{display:none!important}" });
      await page.waitForTimeout(150);
      const { width, height } = DEVICES[shot.device].viewport;
      const boxes = [];
      for (const [i, locator] of shot.markers(page).entries()) {
        const box = await locator
          .first()
          .boundingBox({ timeout: 5000 })
          .catch(() => null);
        if (!box) throw new Error(`${shot.id}: marker ${i + 1} not found`);
        const x = Math.max(0, box.x);
        const y = Math.max(0, box.y);
        const w = Math.min(width, box.x + box.width) - x;
        const h = Math.min(height, box.y + box.height) - y;
        if (w <= 0 || h <= 0) throw new Error(`${shot.id}: marker ${i + 1} is off screen`);
        boxes.push({ x, y, w, h });
      }

      // On a computer, keep the part of the screen around the marked controls (with
      // some context) so the guide stays readable; a phone shows its whole screen.
      let clip = { x: 0, y: 0, width, height };
      if (shot.device === "desktop" && shot.crop !== false) {
        const pad = 140;
        // A window that is open (or another area the shot names) is kept whole.
        const keep = [...boxes];
        const focus = shot.focus
          ? await shot
              .focus(page)
              .first()
              .boundingBox()
              .catch(() => null)
          : null;
        if (focus)
          keep.push({
            x: focus.x + pad - 24,
            y: focus.y + pad - 24,
            w: focus.width - 2 * (pad - 24),
            h: focus.height - 2 * (pad - 24),
          });
        let x0 = Math.min(...keep.map((b) => b.x)) - pad;
        let y0 = Math.min(...keep.map((b) => b.y)) - pad;
        let x1 = Math.max(...keep.map((b) => b.x + b.w)) + pad;
        let y1 = Math.max(...keep.map((b) => b.y + b.h)) + pad;
        const minW = 960;
        const minH = 560;
        if (x1 - x0 < minW) {
          const c = (x0 + x1) / 2;
          x0 = c - minW / 2;
          x1 = c + minW / 2;
        }
        if (y1 - y0 < minH) {
          const c = (y0 + y1) / 2;
          y0 = c - minH / 2;
          y1 = c + minH / 2;
        }
        // Shift back inside the screen, then clamp.
        if (x0 < 0) [x0, x1] = [0, x1 - x0];
        if (y0 < 0) [y0, y1] = [0, y1 - y0];
        if (x1 > width) [x0, x1] = [Math.max(0, x0 - (x1 - width)), width];
        if (y1 > height) [y0, y1] = [Math.max(0, y0 - (y1 - height)), height];
        clip = {
          x: Math.round(x0),
          y: Math.round(y0),
          width: Math.round(x1 - x0),
          height: Math.round(y1 - y0),
        };
      }
      const markers = boxes.map((b, i) => ({
        n: i + 1,
        x: round(((b.x - clip.x) / clip.width) * 100),
        y: round(((b.y - clip.y) / clip.height) * 100),
        w: round((b.w / clip.width) * 100),
        h: round((b.h / clip.height) * 100),
      }));
      // Crop a screenshot of the visible screen (marker boxes are in screen pixels).
      const scale = DEVICES[shot.device].deviceScaleFactor;
      const png = await sharp(await page.screenshot())
        .extract({
          left: clip.x * scale,
          top: clip.y * scale,
          width: clip.width * scale,
          height: clip.height * scale,
        })
        .png()
        .toBuffer();
      // The file name carries a short content hash, so a new screenshot is never
      // served from an old cached copy.
      const webp = await sharp(png).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
      const meta = { ...webp.info, size: webp.data.length };
      const hash = createHash("sha256").update(webp.data).digest("hex").slice(0, 8);
      const file = `${shot.id}.${hash}.webp`;
      for (const old of await readdir(outDir)) {
        if (old.startsWith(`${shot.id}.`) && old !== file) await rm(path.join(outDir, old));
      }
      await writeFile(path.join(outDir, file), webp.data);
      manifest[shot.id] = {
        src: `/help/${file}`,
        width: meta.width,
        height: meta.height,
        device: shot.device,
        markers,
      };
      console.log(
        `${shot.id}: ${meta.width}×${meta.height}, ${markers.length} markers, ${Math.round(meta.size / 1024)} KB`,
      );
      if (shot.cleanup) await shot.cleanup(page);
    }
  } finally {
    await browser.close();
  }
  const sorted = Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
  );
  await writeFile(manifestPath, `${JSON.stringify(sorted, null, 2)}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
