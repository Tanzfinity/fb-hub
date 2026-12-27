import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";

/**
 * Measurable values from the approved Sunrise design (24/12/2026), checked with computed styles:
 * the two-row desktop header (logo, search, My work; then the word menus and All pages), the
 * typeface; no sideways scroll at the desktop and tablet widths; and, below 768 px, the phone
 * header and the bar of words (44 px targets, a readable current tab) that never covers the page;
 * and the All pages page listing the menus, with a box that filters it.
 *
 * Signs in as E2E_OWNER_* and only browses, so it can run against the demo account. With
 * E2E_READ_ONLY=1 every test that writes data is skipped.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const readOnly = process.env.E2E_READ_ONLY === "1";

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

/** Signs in and returns the workspace base path (/app/<slug>). */
async function signIn(page: Page, opts?: { dark?: boolean }) {
  if (opts?.dark)
    await page.addInitScript(() => {
      try {
        localStorage.setItem("fbhub-theme", "dark");
      } catch {
        // Storage unavailable: the test then fails on the colours, which is what we want.
      }
    });
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/app\//);
  return `/app/${new URL(page.url()).pathname.split("/")[2]}`;
}

const css = (page: Page, selector: string, prop: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

async function noSidewaysScroll(page: Page) {
  const { scroll, view } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(view);
}

const topMenu = (page: Page, name: string) =>
  page.locator("[data-top-header]").getByRole("button", { name, exact: true });

test("desktop header: two rows, with the menus as words", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page);
  await page.goto(`${base}/rota`);

  const header = page.locator("[data-top-header]");
  await expect(header).toBeVisible();
  expect((await header.boundingBox())?.height ?? 999).toBeLessThanOrEqual(120);
  await expect(header.getByRole("link", { name: "Taventra Hub" })).toBeVisible();
  await expect(header.getByRole("link", { name: /^My work/ })).toBeVisible();
  const bar = header.getByRole("navigation", { name: "Main menu" });
  await expect(bar.getByRole("link", { name: "Home", exact: true })).toBeVisible();
  // Words only.
  await expect(bar.locator("svg:visible")).toHaveCount(0);
  for (const b of await bar.locator("button:visible").all())
    expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // The open page's menu is marked; there is no sidebar or rail.
  await expect(topMenu(page, "HR & Payroll")).toHaveAttribute("aria-current", "true");
  await expect(page.locator("[data-sidebar], [data-rail]")).toHaveCount(0);
  await expect(page.locator("[data-bottom-bar]")).toBeHidden();
  expect(await css(page, "body", "font-family")).toMatch(/Inter/);
});

test("a menu opens its pages; Esc closes it and focus returns", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page);
  await page.goto(base);
  const button = topMenu(page, "HR & Payroll");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  const panel = page.locator("#header-menu-people");
  await expect(panel).toBeVisible();
  await expect(panel.locator(`a[href="${base}/rota"]`)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
  // Only one menu at a time.
  await button.click();
  await topMenu(page, "Operations").click();
  await expect(panel).toBeHidden();
  await expect(page.locator("#header-menu-operations")).toBeVisible();
  // A click outside closes it.
  await page.mouse.click(5, 890);
  await expect(page.locator("#header-menu-operations")).toBeHidden();
});

test("All pages lists every menu and the settings", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page);
  await page.goto(base);
  await topMenu(page, "All pages").click();
  const panel = page.locator("#header-menu-all-pages");
  await expect(panel).toBeVisible();
  await expect(panel.locator(`a[href="${base}/settings/locations"]`)).toBeVisible();
  await expect(panel.locator('a[href="/help"]')).toBeVisible();
  await panel.locator(`a[href="${base}/settings"]`).click();
  await page.waitForURL(`**${base}/settings`);
  await expect(panel).toBeHidden();
});

for (const width of [1024, 768]) {
  test(`at ${width} px the header shows its menus and the phone bar is hidden`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const base = await signIn(page);
    await page.goto(base);
    await expect(page.locator("[data-top-header]")).toBeVisible();
    await expect(topMenu(page, width >= 1024 ? "All pages" : "Menu")).toBeVisible();
    await expect(page.locator("[data-bottom-bar]")).toBeHidden();
    await noSidewaysScroll(page);
  });
}

test("no sideways scroll at 1440, 1280, 1024 and 768 px", async ({ page }) => {
  test.setTimeout(240_000);
  const base = await signIn(page);
  for (const width of [1440, 1280, 1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base);
    await expect(page.locator("h1:visible").first()).toBeVisible();
    await noSidewaysScroll(page);
  }
});

/** Opens the first property's row and then its "Edit details". */
async function openPropertyDetails(page: Page, name?: string) {
  // The list is in the order of the names, so a renamed property is looked for by its new one.
  const rows = page.getByRole("main").locator("details");
  const row = (name ? rows.filter({ hasText: name }) : rows).first();
  // With one property the row starts open.
  if ((await row.getAttribute("open")) === null) await row.locator("summary").first().click();
  const details = row.locator("details").filter({ has: page.getByLabel("Property name") });
  await details.locator("summary").click();
  return details;
}

test("long property name keeps the phone header in one row at 360 px", async ({ page }) => {
  test.skip(readOnly, "Writes data (renames a property); skipped with E2E_READ_ONLY=1.");
  const base = await signIn(page);
  await page.goto(`${base}/settings/locations`);
  const details = await openPropertyDetails(page);
  const nameField = details.getByLabel("Property name");
  const original = await nameField.inputValue();
  const long = "The Very Long Named Riverside Hotel, Brasserie and Rooftop Bar".slice(0, 60);
  expect(long).toHaveLength(60);
  try {
    await nameField.fill(long);
    await details.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(long).filter({ visible: true }).first()).toBeVisible();

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(base);
    const shown = page.locator("[data-phone-header]").getByText(long.slice(0, 10)).first();
    await expect(shown).toBeAttached();
    expect((await shown.boundingBox())?.width ?? 0).toBeLessThan(360);
    await noSidewaysScroll(page);
  } finally {
    await page.goto(`${base}/settings/locations`);
    const again = await openPropertyDetails(page, long);
    await again.getByLabel("Property name").fill(original);
    await again.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(original).filter({ visible: true }).first()).toBeVisible();
  }
});

for (const dark of [false, true])
  test(`phone bar has Home, My work, Rota, Menu with 44 px targets (${dark ? "dark" : "light"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const base = await signIn(page, { dark });
    await page.goto(base);
    const bar = page.locator("[data-bottom-bar]");
    await expect(bar).toBeVisible();
    const tabs = bar.locator(":scope > ul").getByRole("link");
    // My work's text also holds its count pill, so it is matched loosely.
    await expect(tabs).toHaveText(["Home", /My work/, "Rota", "Menu"]);
    await expect(bar.getByRole("link", { name: /^My work( \(\d+\))?$/ })).toBeVisible();
    for (const tab of await tabs.all()) {
      const box = await tab.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    // The current tab: one, Home here. Its contrast is in src/lib/contrast.test.ts.
    const current = bar.locator(':scope > ul [aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText("Home");

    // Home's header: the account, the page's name and search; New is beside "Today".
    const header = page.locator("[data-phone-header]");
    await expect(header.getByRole("button", { name: "Account" })).toBeVisible();
    await expect(header.getByRole("heading", { name: "Home", level: 1 })).toBeVisible();
    await expect(header.getByRole("link", { name: "Search" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("button", { name: "New" })).toBeVisible();
    await expect(page.locator("[data-top-header]")).toBeHidden();
    // Other pages: the brand, search and New.
    await page.goto(`${base}/tasks`);
    await expect(header.getByRole("link", { name: "Taventra Hub" })).toBeVisible();
    await expect(header.getByRole("link", { name: "Search" })).toBeVisible();
    await expect(header.getByRole("button", { name: "New" })).toBeVisible();
  });

test("the phone's menu: an area opens its list, Back and a second tap never leave the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const base = await signIn(page);
  await page.goto(`${base}/tasks`);
  const bar = page.locator("[data-bottom-bar]");
  await bar.getByRole("link", { name: "Home" }).click();
  await page.waitForURL(`**${base}`);
  await page.waitForLoadState("networkidle");
  const operations = page.locator('#main [data-tile="operations"]');
  await operations.click();
  const menu = page.locator('section[role="main"]');
  await expect(menu.getByRole("heading", { name: "Operations", level: 1 })).toBeFocused();
  await expect(page.locator("#main")).toHaveAttribute("inert", "");
  // Past the time in which a tap on the same spot counts as a double tap.
  await page.waitForTimeout(450);
  await menu.getByRole("button", { name: "Back" }).dblclick();
  await expect(menu).toBeHidden();
  await expect(operations).toBeFocused();
  await bar.getByRole("link", { name: "Menu" }).click();
  await expect(menu.getByRole("heading", { name: "Menu", level: 1 })).toBeVisible();
  // A link to the page that is already open only closes the menu.
  await bar.getByRole("link", { name: "Home" }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator("#main")).not.toHaveAttribute("inert", "");
});

for (const width of [390, 360])
  test(`at ${width} px the bottom bar never covers the end of a long page`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const base = await signIn(page);
    for (const path of ["", "/settings", "/rota"]) {
      await page.goto(base + path);
      await expect(page.locator("h1:visible").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const { last, barTop, padding, barSpace } = await page.evaluate(() => {
        const focusable = [
          ...document.querySelectorAll<HTMLElement>(
            "main a[href], main button, main input, main select, main textarea, main [tabindex]",
          ),
        ].filter(
          // Reachable by Tab: shown, and not inside a closed disclosure.
          (el) =>
            el.tabIndex >= 0 &&
            el.checkVisibility({ visibilityProperty: true }) &&
            !el.closest("details:not([open]) > :not(summary)"),
        );
        const bar = document.querySelector("[data-bottom-bar]")!.getBoundingClientRect();
        return {
          last: focusable.at(-1)!.getBoundingClientRect().bottom,
          barTop: bar.top,
          barSpace: window.innerHeight - bar.top,
          padding: parseFloat(getComputedStyle(document.querySelector("main")!).paddingBottom),
        };
      });
      expect(last, path || "/").toBeLessThanOrEqual(barTop);
      // The page keeps the bar and the gap under it free below its content (plus the safe area on
      // phones with a home indicator, which the padding adds through env(safe-area-inset-bottom)).
      expect(padding).toBeGreaterThanOrEqual(barSpace);
    }
  });

for (const dark of [false, true])
  test(`All pages lists the menus and filters as you type (${dark ? "dark" : "light"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const base = await signIn(page, { dark });
    await page.goto(`${base}/more`);
    const menu = page.getByRole("main").getByRole("navigation", { name: "All pages" });
    // Headings are the header's menus, in its order (whichever the demo shows), then Settings.
    const groups = [
      "Operations",
      "Food & Beverage",
      "Events",
      "Rooms",
      "Spa",
      "HR & Payroll",
      "Finance",
      "Safety & Compliance",
      "Reports",
      "Settings",
    ];
    const headings = await menu.locator("h2").allTextContents();
    expect(headings.length).toBeGreaterThan(0);
    expect(headings).toEqual(groups.filter((g) => headings.includes(g)));
    const links = menu.getByRole("link");
    await expect(links.first()).toHaveText("Home");
    await expect(links.last()).toHaveText(/^Help/);
    for (const link of await links.all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    // The box is reached by keyboard and filters the list; with no match it offers full search.
    const box = menu.getByRole("searchbox", { name: "Find a page" });
    await box.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(box).toBeFocused();
    await page.keyboard.type("waste");
    // A phone has a line about the page under its name.
    await expect(links).toHaveText([/^Waste/]);
    await box.fill("zzqq");
    await expect(links).toHaveText(["Search everything for “zzqq”"]);
    await expect(links).toHaveAttribute("href", `${base}/search?q=zzqq`);
  });

test("no sideways scroll at 430, 390 and 360 px", async ({ page }) => {
  test.setTimeout(480_000);
  const base = await signIn(page);
  for (const width of [430, 390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of [
      "",
      "/settings",
      "/approvals",
      "/more",
      "/search?q=cl",
      "/notifications",
      "/me",
    ]) {
      await page.goto(base + path);
      await expect(page.locator("h1:visible").first()).toBeVisible();
      await noSidewaysScroll(page);
    }
  }
});

for (const [width, height] of [
  [360, 640],
  [375, 667],
] as const)
  test(`at ${width}×${height} the bottom bar never hides an item in the New menu`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const base = await signIn(page);
    // From the top of the page (the demo banner pushes the header down) and with the header stuck.
    for (const scrolled of [false, true]) {
      await page.goto(base);
      await expect(page.locator("h1:visible").first()).toBeVisible();
      if (scrolled) await page.evaluate(() => window.scrollTo(0, 400));
      const button = page.getByRole("main").getByRole("button", { name: "New" });
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      const panel = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
      const items = panel.locator("a, button, input");
      const count = await items.count();
      expect(count).toBeGreaterThan(1);
      for (let i = 0; i < count; i++) {
        const item = items.nth(i);
        if (!(await item.isVisible())) continue; // e.g. the theme choices behind their labels
        await item.focus();
        const seen = await item.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const bar = document.querySelector("[data-bottom-bar]")!.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return {
            above: r.top >= 0 && r.bottom <= bar.top,
            onTop: !!hit && (el === hit || el.contains(hit) || hit.contains(el)),
            label: el.textContent?.trim() || el.getAttribute("aria-label"),
          };
        });
        expect(seen.above, `${seen.label} ends above the bar`).toBe(true);
        expect(seen.onTop, `${seen.label} is not covered`).toBe(true);
      }
      await page.keyboard.press("Escape");
    }
  });
