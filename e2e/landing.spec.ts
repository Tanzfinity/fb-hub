import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";

/**
 * Landing page (LP9-C, 13/12/2026): links, slideshow pause, the two embedded request-access
 * forms, no sideways scroll, a saved dark theme, no-JS rendering and axe (WCAG 2.2 AA).
 * Needs no test accounts, only a running app. Submits no form.
 */
const axeSource = readFileSync(join(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");

/**
 * Scrolls through the page and stays at the bottom: reveals only fade in on entry, so everything
 * above the viewport is fully revealed and axe does not measure contrast mid-fade.
 */
async function scrollThrough(page: Page) {
  await entranceDone(page);
  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight / 2));
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await entranceDone(page);
}

/** Waits until no time-based (non-scroll-linked) animation is still running. */
async function entranceDone(page: Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          !(a.timeline instanceof DocumentTimeline) ||
          a.playState !== "running" ||
          a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
}

async function runAxe(page: Page, scope?: string) {
  await page.evaluate(axeSource);
  return page.evaluate(async (scopeSelector) => {
    const axe = (
      window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<unknown> } }
    ).axe;
    const result = (await axe.run(
      scopeSelector ? document.querySelector(scopeSelector)! : document,
      {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
      },
    )) as { violations: { id: string; nodes: { target: unknown; html: string }[] }[] };
    return result.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => `${JSON.stringify(n.target)} ${n.html.slice(0, 120)}`),
    }));
  }, scope);
}

test.describe("Landing page", () => {
  for (const width of [360, 390, 820, 1280, 1440, 1920]) {
    test(`no sideways scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await scrollThrough(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test("calls to action go to today's destinations", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const hero = page.locator("section").filter({ has: page.getByRole("heading", { level: 1 }) });
    await expect(hero.getByRole("link", { name: "Request access" })).toHaveAttribute(
      "href",
      "/request-access",
    );
    await expect(hero.getByRole("link", { name: "Request a demo" })).toHaveAttribute(
      "href",
      "/request-access?for=demo",
    );
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    await expect(header.getByRole("link", { name: "Integrations" })).toHaveAttribute(
      "href",
      "/integrations",
    );
    await header.getByRole("button", { name: "Who it's for" }).click();
    await header.getByRole("link", { name: "Kitchen and food safety" }).click();
    await expect(page).toHaveURL(/#kitchen$/);
  });

  test("the slideshow pause button works", async ({ page }) => {
    await page.goto("/");
    const pause = page.getByRole("button", { name: "Pause slideshow" });
    await expect(pause).toHaveAttribute("aria-pressed", "false");
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Show card 3" }).click();
    await expect(page.getByRole("button", { name: "Show card 3" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("both request-access forms load when scrolled to", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#lp1-business")).toHaveCount(0);
    await page.locator("#request").scrollIntoViewIfNeeded();
    await expect(page.locator("#lp1-business")).toBeVisible({ timeout: 15_000 });
    await page.locator("#talk").scrollIntoViewIfNeeded();
    await expect(page.locator("#lp2-business")).toBeVisible({ timeout: 15_000 });
  });

  test("readable with JavaScript off", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Front desk and reception" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Request a demo" }).first()).toBeVisible();
    await context.close();
  });

  test("a saved dark theme leaves the page light", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("fbhub-theme", "dark"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const body = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(body).toBe("rgb(255, 251, 247)");
    const heading = await page
      .getByRole("heading", { level: 1 })
      .evaluate((el) => getComputedStyle(el).color);
    expect(heading).toBe("rgb(63, 36, 52)");
  });

  for (const width of [360, 1440]) {
    for (const theme of ["light", "dark"] as const) {
      test(`axe finds no WCAG 2.2 AA violations at ${width}px (${theme} theme stored)`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/");
        await page.evaluate((t) => localStorage.setItem("fbhub-theme", t), theme);
        await page.reload();
        await scrollThrough(page);
        expect(await runAxe(page)).toEqual([]);
      });
    }
  }
});
