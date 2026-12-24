import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import { test } from "./support/test";

/**
 * Navy redesign N8: the signed-out pages at 360 px in the dark theme. No sideways scroll, the
 * page title at the board size (26 px on phones) and 0 axe violations (WCAG 2.2 AA).
 * Needs no test accounts, only a running app.
 */
const axeSource = readFileSync(join(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");

const PAGES = ["/sign-in", "/sign-up", "/forgot-password", "/request-access"];

test("print uses the light tokens in the dark theme (N6 print rule)", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fbhub-theme", "dark"));
  await page.goto("/sign-in");
  // The two colours are the --foreground token: Sunrise dark #F8ECEE = rgb(248, 236, 238), and on
  // paper the light theme's #14263D = rgb(20, 38, 61) (src/app/globals.css). Update both if that
  // token changes.
  const ink = () => page.evaluate(() => getComputedStyle(document.querySelector("main")!).color);
  expect(await ink()).toBe("rgb(248, 236, 238)"); // dark foreground on screen
  await page.emulateMedia({ media: "print" });
  expect(await ink()).toBe("rgb(20, 38, 61)"); // light foreground on paper
});

test.describe("signed-out pages at 360 px", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  for (const path of PAGES) {
    for (const theme of ["dark", "light"] as const) {
      test(`${path} has no sideways scroll at 360 px in ${theme}`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem("fbhub-theme", t), theme);
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute(
          "data-theme",
          theme === "dark" ? "dark" : "light",
        );
        const { scroll, client } = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
        }));
        expect(scroll, "page must not scroll sideways").toBeLessThanOrEqual(client);

        const title = page.locator("main h1, main h2").first();
        await expect(title).toBeVisible();
        expect(await title.evaluate((el) => getComputedStyle(el).fontSize)).toMatch(/^(26|30)px$/);

        await page.addScriptTag({ content: axeSource });
        const violations = await page.evaluate(async () => {
          const axe = (
            window as unknown as {
              axe: {
                run: (
                  ...a: unknown[]
                ) => Promise<{ violations: { id: string; nodes: unknown[] }[] }>;
              };
            }
          ).axe;
          const r = await axe.run(document, {
            runOnly: {
              type: "tag",
              values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
            },
          });
          return r.violations.map((v) => `${v.id} (${v.nodes.length})`);
        });
        expect(violations).toEqual([]);
      });
    }
  }
});
