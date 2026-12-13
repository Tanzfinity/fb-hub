import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Sidebar and dashboard redesign (plan 3): the grouped menu, the jump box and the new
 * overview. Signed-in owner of a fresh workspace; skipped without the owner account.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

const axeSource = readFileSync(join(process.cwd(), "node_modules/axe-core/axe.min.js"), "utf8");

declare const axe: {
  run: (
    ctx: Document,
    opts: { runOnly: string[] },
  ) => Promise<{ violations: { id: string; nodes: unknown[] }[] }>;
};

async function signIn(page: Page, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    try {
      localStorage.setItem("fbhub-theme", t);
    } catch {}
  }, theme);
  await page.reload();
  await page.getByRole("heading", { level: 1 }).first().waitFor();
}

async function violations(page: Page) {
  await page.evaluate(axeSource);
  const result = await page.evaluate(() =>
    axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] }),
  );
  return result.violations.map((v) => `${v.id} (${v.nodes.length})`);
}

test("Dashboard: menu groups, jump box, overview, small screen and accessibility", async ({
  browser,
}) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "en-GB",
  });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("owner creates a workspace with every module", async () => {
    await signIn(page, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Dashboard Inn");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);
  });

  await test.step("the overview shows its headings and the glance list", async () => {
    await expect(page.getByRole("heading", { name: "Key Priorities" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Today at a glance" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Dashboard settings" })).toBeVisible();
  });

  await test.step("Ctrl+K focuses the jump box and 'time' opens Timesheets", async () => {
    await page.keyboard.press("Control+k");
    const jump = page.getByRole("combobox", { name: "Jump to a page or search" });
    await expect(jump).toBeFocused();
    await jump.fill("time");
    await expect(page.getByRole("option").first()).toBeVisible();
    await page.keyboard.press("Enter");
    await page.waitForURL(`**/app/${slug}/rota/timesheets`);
    await expect(page.getByRole("heading", { name: "Timesheets", exact: true })).toBeVisible();
    await page.goto(`/app/${slug}`);
  });

  await test.step("the People area opens its dashboard, with its sections as tabs", async () => {
    // The header's area row (12/12/2026): the area is a menu button; its menu links to the dashboard.
    await page.locator('[data-area-button="people"]').click();
    await page.getByRole("link", { name: /^Open .*dashboard$/ }).click();
    await page.waitForURL(`**/app/${slug}/areas/people`);
    const tabs = page.getByRole("navigation", { name: "People & Workforce sections" });
    // The first tab is the area's dashboard ("People dashboard").
    await expect(tabs.getByRole("link", { name: /dashboard$/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await tabs.getByRole("link", { name: "Timesheets" }).click();
    await page.waitForURL(`**/app/${slug}/rota/timesheets`);
    await expect(tabs.getByRole("link", { name: "Timesheets" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.goto(`/app/${slug}`);
  });

  await test.step("an overdue task puts an item in Needs you now", async () => {
    // The redesigned list only shows its Open/Snoozed tabs when something is waiting.
    const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const yesterday = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
    await page.goto(`/app/${slug}/tasks`);
    await page.getByText("New task").click();
    await page.getByLabel("Task", { exact: true }).fill("Check the cellar cooler");
    await page.getByLabel(/^Due/).fill(yesterday);
    await page.getByRole("button", { name: "Create task" }).click();
    await page.waitForURL(`**/tasks/*`);
    await page.goto(`/app/${slug}`);
  });

  await test.step("ArrowRight on the Open tab selects Snoozed", async () => {
    const open = page.getByRole("tab", { name: /^Open/ }).first();
    await open.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: /^Snoozed/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  for (const width of [360, 1440]) {
    for (const theme of ["light", "dark"] as const) {
      await test.step(`no sideways scroll and no axe violations at ${width} px, ${theme}`, async () => {
        await page.setViewportSize({ width, height: width < 600 ? 800 : 900 });
        await page.goto(`/app/${slug}`);
        await setTheme(page, theme);
        // The phone Overview (owner, 12/12/2026) leads with "Needs you"; the desktop with Key Priorities.
        await expect(
          page.getByRole("heading", { name: width < 600 ? "Needs you" : "Key Priorities" }),
        ).toBeVisible();
        const dims = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          iw: window.innerWidth,
        }));
        expect(dims.sw).toBeLessThanOrEqual(dims.iw);
        expect(await violations(page)).toEqual([]);
      });
    }
  }

  expect(consoleErrors).toEqual([]);
});
