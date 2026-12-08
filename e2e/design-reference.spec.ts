import { expect, test, type Page } from "@playwright/test";

/**
 * Navy redesign, measurable values from the approved boards (docs/design/reference/), checked with
 * computed styles: the navy sidebar (262 px), the turquoise active item with navy text, the page
 * ground, card corners, the typeface and the page title size; the 72 px icon rail at 768–1279 px
 * with keyboard fly-outs; the sidebar menu scrolling on its own while the foot stays visible; and no
 * sideways scroll at the desktop and tablet widths; and, below 768 px, the navy phone header and
 * the bottom bar (five tabs, 44 px targets, a readable current tab) that never covers the page; and
 * the More page listing the menu under its group headings, with a box that filters it.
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

const NAVY = "rgb(16, 44, 64)"; // #102C40
const NAVY_DARK = "rgb(6, 20, 31)"; // #06141F
const TURQUOISE = "rgb(32, 214, 190)"; // #20D6BE
const GROUND_LIGHT = "rgb(232, 247, 243)"; // #E8F7F3
const GROUND_DARK = "rgb(10, 28, 42)"; // #0A1C2A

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

test("light: navy sidebar 262 px, turquoise active item, mint ground, Plus Jakarta Sans", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page);
  await page.goto(base);

  const sidebar = page.locator("[data-sidebar]");
  await expect(sidebar).toBeVisible();
  expect((await sidebar.boundingBox())?.width).toBe(262);
  expect(await css(page, "[data-sidebar]", "background-color")).toBe(NAVY);

  const active = sidebar.locator('[aria-current="page"]');
  await expect(active).toHaveCount(1);
  expect(await active.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(TURQUOISE);
  expect(await active.evaluate((el) => getComputedStyle(el).color)).toBe(NAVY);

  expect(await css(page, "body", "background-color")).toBe(GROUND_LIGHT);
  expect(await css(page, "body", "font-family")).toMatch(/Plus Jakarta Sans/i);

  // The rail and the phone bar are not shown at this width.
  await expect(page.locator("[data-rail]")).toBeHidden();
});

test("dark: sidebar #06141F and ground #0A1C2A", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page, { dark: true });
  await page.goto(base);
  await expect(page.locator("[data-sidebar]")).toBeVisible();
  expect(await css(page, "[data-sidebar]", "background-color")).toBe(NAVY_DARK);
  expect(await css(page, "body", "background-color")).toBe(GROUND_DARK);
});

test("cards have 20 px corners and the title is 30 px (26 px on phones)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page);
  await page.goto(`${base}/settings`);
  await expect(page.locator("h1").first()).toBeVisible();
  expect(await css(page, '[data-slot="card"]', "border-top-left-radius")).toBe("20px");
  expect(await css(page, "h1", "font-size")).toBe("30px");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("h1").first()).toBeVisible();
  expect(await css(page, "h1", "font-size")).toBe("26px");
});

for (const width of [1024, 768]) {
  test(`icon rail is 72 px at ${width} px, and the phone bar is hidden`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const base = await signIn(page);
    await page.goto(base);
    const rail = page.locator("[data-rail]");
    await expect(rail).toBeVisible();
    expect((await rail.boundingBox())?.width).toBe(72);
    expect(await css(page, "[data-rail]", "background-color")).toBe(NAVY);
    await expect(page.locator("[data-sidebar]")).toBeHidden();
    await expect(page.locator("[data-bottom-bar]")).toBeHidden();
  });
}

test("rail fly-out opens on Enter and closes on Escape, returning focus", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  const base = await signIn(page);
  await page.goto(base);
  const trigger = page.locator("[data-rail] button[aria-haspopup]").first();
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  const flyout = page.locator("[data-rail-flyout]");
  await expect(flyout).toBeVisible();
  expect(await flyout.getByRole("link").count()).toBeGreaterThan(1);
  // Focus moves into the fly-out; the arrow keys move between its pages.
  await expect(flyout.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(flyout.getByRole("link").nth(1)).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(flyout).toBeHidden();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toBeFocused();
});

/** Whether the element's box lies inside the scrolling menu's visible area. */
const inMenuView = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const menu = document.querySelector("[data-sidebar-menu]")!.getBoundingClientRect();
    const el = document.querySelector(sel)!.getBoundingClientRect();
    return el.top >= menu.top && el.bottom <= menu.bottom;
  }, selector);

const APPROVALS = '[data-sidebar-menu] a[href$="/approvals"]';
const cue = (page: Page, edge: "top" | "bottom") =>
  page.locator(`[data-sidebar] [data-scroll-cue="${edge}"]`);

test("at 1440×900 Approvals stays in view with the largest group open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page);
  await page.goto(base);
  const menu = page.locator("[data-sidebar-menu]");
  await expect(menu).toBeVisible();
  expect(await inMenuView(page, APPROVALS)).toBe(true);
  await expect(cue(page, "bottom")).toHaveAttribute("data-visible", "false");

  // Open the group with the most pages (the deepest one in this business).
  const buttons = await menu.locator("button[aria-controls]").all();
  let deepest = buttons[0];
  let most = -1;
  for (const button of buttons) {
    const id = await button.getAttribute("aria-controls");
    const count = await page.locator(`[id="${id}"] a`).count();
    if (count > most) [deepest, most] = [button, count];
  }
  if ((await deepest.getAttribute("aria-expanded")) !== "true") await deepest.click();
  await expect(deepest).toHaveAttribute("aria-expanded", "true");
  expect(await inMenuView(page, APPROVALS)).toBe(true);
  await expect(page.locator("[data-sidebar-foot]")).toBeInViewport({ ratio: 1 });
});

test("the menu shows a fade while pages are hidden, and drops it at the end", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = await signIn(page);
  await page.goto(base);
  const menu = page.locator("[data-sidebar-menu]");
  const closed = menu.locator("button[aria-expanded='false']");
  while ((await closed.count()) > 0) await closed.first().click();
  // Clicking the lower groups scrolls the menu a little: start from the top.
  await menu.evaluate((el) => el.scrollTo(0, 0));
  await expect(cue(page, "bottom")).toHaveAttribute("data-visible", "true");
  await expect(cue(page, "top")).toHaveAttribute("data-visible", "false");
  await expect(cue(page, "bottom")).toHaveAttribute("aria-hidden", "true");

  await menu.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(cue(page, "bottom")).toHaveAttribute("data-visible", "false");
  await expect(cue(page, "top")).toHaveAttribute("data-visible", "true");
  expect(await inMenuView(page, APPROVALS)).toBe(true);
});

test("the sidebar menu scrolls on its own while the foot stays visible", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const base = await signIn(page);
  await page.goto(base);
  const menu = page.locator("[data-sidebar-menu]");
  await expect(menu).toBeVisible();
  expect(await css(page, "[data-sidebar-menu]", "overflow-y")).toBe("auto");
  // Open every group so the menu is longer than the window.
  const closed = menu.locator("button[aria-expanded='false']");
  while ((await closed.count()) > 0) await closed.first().click();
  const { scrollHeight, clientHeight } = await menu.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(scrollHeight).toBeGreaterThan(clientHeight);

  const foot = page.locator("[data-sidebar-foot]");
  await expect(foot).toBeInViewport({ ratio: 1 });
  await menu.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(foot).toBeInViewport({ ratio: 1 });
  // The page itself did not scroll to show the end of the menu.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("no sideways scroll at 1440, 1280, 1024 and 768 px", async ({ page }) => {
  test.setTimeout(240_000);
  const base = await signIn(page);
  for (const width of [1440, 1280, 1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base);
    await expect(page.locator("h1").first()).toBeVisible();
    await noSidewaysScroll(page);
  }
});

test("long property name truncates with a title at 360 px", async ({ page }) => {
  test.skip(readOnly, "Writes data (renames a property); skipped with E2E_READ_ONLY=1.");
  const base = await signIn(page);
  await page.goto(`${base}/settings/locations`);
  const details = page.locator("details").first();
  await details.locator("summary").click();
  const nameField = details.getByLabel("Property name");
  const original = await nameField.inputValue();
  const long = "The Very Long Named Riverside Hotel, Brasserie and Rooftop Bar".slice(0, 60);
  expect(long).toHaveLength(60);
  try {
    await nameField.fill(long);
    await details.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(long).first()).toBeVisible();

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(base);
    const shown = page
      .locator("[data-phone-context] [title]")
      .filter({ hasText: long.slice(0, 10) })
      .first();
    await expect(shown).toHaveAttribute("title", long);
    expect((await shown.boundingBox())?.width ?? 0).toBeLessThan(360);
    await noSidewaysScroll(page);
  } finally {
    await page.goto(`${base}/settings/locations`);
    const again = page.locator("details").first();
    await again.locator("summary").click();
    await again.getByLabel("Property name").fill(original);
    await again.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(original).first()).toBeVisible();
  }
});

/** WCAG contrast ratio of two computed rgb() colours. */
function contrast(a: string, b: string) {
  const lum = (rgb: string) => {
    const [r, g, bl] = (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const ch = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(bl);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

for (const dark of [false, true])
  test(`phone bar has Overview, Briefing, Tasks, Approvals, More with 44 px targets (${dark ? "dark" : "light"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const base = await signIn(page, { dark });
    await page.goto(base);
    const bar = page.locator("[data-bottom-bar]");
    await expect(bar).toBeVisible();
    const tabs = bar.getByRole("link");
    // Approvals' text also holds its count pill, so it is matched loosely.
    await expect(tabs).toHaveText(["Overview", "Briefing", "Tasks", /Approvals/, "More"]);
    await expect(bar.getByRole("link", { name: /^Approvals( \(\d+\))?$/ })).toBeVisible();
    for (const tab of await tabs.all()) {
      const box = await tab.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    // The current tab: one, Overview here, and its text reads at 4.5:1 or more on its fill.
    const current = bar.locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText("Overview");
    const { bg, fg } = await current.evaluate((el) => ({
      bg: getComputedStyle(el).backgroundColor,
      fg: getComputedStyle(el).color,
    }));
    expect(contrast(bg, fg)).toBeGreaterThanOrEqual(4.5);

    // The navy header: the brand, notifications and the account menu; the sidebar and rail are hidden.
    const header = page.locator("[data-phone-header]");
    await expect(header).toBeVisible();
    expect(await css(page, "[data-phone-header]", "background-color")).toBe(
      dark ? NAVY_DARK : NAVY,
    );
    await expect(header.getByRole("link", { name: "Taventra Hub" })).toBeVisible();
    await expect(header.getByRole("link", { name: /^Notifications/ })).toBeVisible();
    await expect(header.getByRole("link", { name: "Search" })).toBeVisible();
    await expect(header.getByRole("button", { name: "Your account" })).toBeVisible();
    await expect(page.locator("[data-sidebar]")).toBeHidden();
    await expect(page.locator("[data-rail]")).toBeHidden();
  });

for (const width of [390, 360])
  test(`at ${width} px the bottom bar never covers the end of a long page`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const base = await signIn(page);
    for (const path of ["", "/settings", "/rota"]) {
      await page.goto(base + path);
      await expect(page.locator("h1").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const { last, barTop, padding, barHeight } = await page.evaluate(() => {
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
          barHeight: bar.height,
          padding: parseFloat(getComputedStyle(document.querySelector("main")!).paddingBottom),
        };
      });
      expect(last, path || "/").toBeLessThanOrEqual(barTop);
      // The page keeps the bar's height free below its content (plus the safe area on phones
      // with a home indicator, which the padding adds through env(safe-area-inset-bottom)).
      expect(padding).toBeGreaterThanOrEqual(barHeight);
    }
  });

for (const dark of [false, true])
  test(`More lists the menu under its group headings and filters as you type (${dark ? "dark" : "light"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const base = await signIn(page, { dark });
    await page.goto(`${base}/more`);
    const menu = page.getByRole("main").getByRole("navigation", { name: "More" });
    // Headings are the menu groups, in menu order (whichever the demo shows).
    const groups = ["Briefing", "Operations", "People", "F&B", "Rooms", "Safety & Compliance"];
    const headings = await menu.locator("h2").allTextContents();
    expect(headings.length).toBeGreaterThan(0);
    expect(headings).toEqual(groups.filter((g) => headings.includes(g)));
    const links = menu.getByRole("link");
    await expect(links.first()).toHaveText("Overview");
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
    await page.keyboard.type("overv");
    await expect(links).toHaveText(["Overview"]);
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
      await expect(page.locator("h1").first()).toBeVisible();
      await noSidewaysScroll(page);
    }
  }
});

for (const [width, height] of [
  [360, 640],
  [375, 667],
] as const)
  test(`at ${width}×${height} the bottom bar never hides an account menu item`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const base = await signIn(page);
    // From the top of the page (the demo banner pushes the header down) and with the header stuck.
    for (const scrolled of [false, true]) {
      await page.goto(base);
      await expect(page.locator("h1").first()).toBeVisible();
      if (scrolled) await page.evaluate(() => window.scrollTo(0, 400));
      const button = page.locator("[data-phone-header]").getByRole("button", {
        name: "Your account",
      });
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      const panel = page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
      const items = panel.locator("a, button, input");
      const count = await items.count();
      expect(count).toBeGreaterThan(4);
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
