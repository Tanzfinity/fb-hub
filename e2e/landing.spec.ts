import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

/**
 * Landing page redesign (06/12/2026): layout at every supported width, no-JS rendering,
 * reduced motion, a saved dark theme, keyboard use of the module tabs and axe (WCAG 2.2 AA).
 * Needs no test accounts, only a running app.
 */
const axeSource = readFileSync(join(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");

/** CSS-module class names are hashed (for example `KyKYYq_name`), so match the trailing name. */
function byClass(name: string) {
  return `[class$="_${name}"], [class*="_${name} "]`;
}

async function box(page: Page, selector: string) {
  const handle = await page.locator(selector).first().boundingBox();
  expect(handle, `${selector} should be on the page`).not.toBeNull();
  return handle!;
}

/**
 * Scrolls through the page and stays at the bottom: reveals only fade in on entry, so everything
 * above the viewport is fully revealed and axe does not measure contrast mid-fade.
 */
async function scrollThrough(page: Page) {
  // The hero entrance (opacity and transform) ends by about 2.9 s; contrast is measured after it.
  await page.waitForTimeout(3_200);
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight / 2));
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
}

async function runAxe(page: Page) {
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const axe = (
      window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<unknown> } }
    ).axe;
    const result = (await axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
    })) as { violations: { id: string; nodes: { target: unknown; html: string }[] }[] };
    return result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => `${JSON.stringify(n.target)} ${n.html.slice(0, 120)}`),
    }));
  });
}

test.describe("Landing page", () => {
  for (const width of [360, 390, 820, 1280, 1440, 1920]) {
    test(`no sideways scroll and sound device layout at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);

      const lid = await box(page, byClass("lid"));
      if (width >= 981) expect(lid.width).toBeGreaterThanOrEqual(572);
      if (width === 360) expect(lid.width).toBeGreaterThanOrEqual(320);

      const phone = await box(page, byClass("heroPhone"));
      const card = await box(page, `li${byClass("fact")}`);
      const overlaps =
        phone.x < card.x + card.width &&
        phone.x + phone.width > card.x &&
        phone.y < card.y + card.height &&
        phone.y + phone.height > card.y;
      expect(overlaps, "hero phone must not cover the first facts card").toBe(false);
    });
  }

  test("reduced motion shows final counter values and nothing hidden", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const values = await page
      .locator(byClass("count"))
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).getPropertyValue("--n").trim()));
    expect(values).toEqual(["23", "140", "37", "86"]);

    const hidden = await page.evaluate(() => {
      const out: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>("[class]")) {
        const tokens = String(el.className).split(/\s+/);
        if (!tokens.some((t) => /_(reveal|enter\d*)$/.test(t))) continue;
        if (Number(getComputedStyle(el).opacity) < 1) out.push(el.className);
      }
      return out;
    });
    expect(hidden).toEqual([]);
  });

  test("readable with JavaScript off", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    for (const name of [
      "Run the shift",
      "Food safety",
      "People and pay",
      "Property",
      "Know-how and reports",
    ]) {
      await expect(page.getByRole("heading", { name, exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole("link", { name: "Try the live demo" }).first()).toBeVisible();
    await context.close();
  });

  test("a saved dark theme leaves the page light", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("fbhub-theme", "dark"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    // The page root (not <body>) sets the light background; it covers the whole viewport.
    const root = await page
      .locator(byClass("page"))
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(root).toBe("rgb(244, 246, 248)");
    const card = await page
      .locator(`li${byClass("fact")}`)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(card).toBe("rgb(255, 255, 255)");
  });

  test("module tabs work from the keyboard", async ({ page }) => {
    await page.goto("/");
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(5);
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    const safety = page.getByRole("tab", { name: "Food safety" });
    await expect(safety).toHaveAttribute("aria-selected", "true");
    await expect(safety).toBeFocused();
    await expect(
      page.getByRole("tabpanel").getByRole("heading", { name: "Allergens" }),
    ).toBeVisible();
    await page.keyboard.press("End");
    const last = page.getByRole("tab", { name: "Know-how and reports" });
    await expect(last).toHaveAttribute("aria-selected", "true");
    await expect(last).toBeFocused();
  });

  for (const width of [1440, 390]) {
    for (const theme of ["light", "dark"] as const) {
      test(`axe finds no WCAG 2.2 AA violations at ${width}px (${theme} theme stored)`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/");
        await page.evaluate((t) => localStorage.setItem("fbhub-theme", t), theme);
        await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await scrollThrough(page);
        expect(await runAxe(page)).toEqual([]);
      });
    }
  }
});
