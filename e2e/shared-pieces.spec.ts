import { expect, test, type Page } from "@playwright/test";

/**
 * Shared pieces (navy redesign N1, 08/12/2026): the page title is 26 to 30 px, cards have a 20 px radius
 * and a page has no sideways scroll at 360 px. Signs in as the owner of a test business and only
 * browses. Tabs have no page yet; their keyboard behaviour is covered by the render test in
 * `src/components/ui/tabs.test.tsx` and Radix, and the dashboard's e2e adds the browser check.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/app\//);
}

/** Opens the settings page of the signed-in business (it has a PageHeader and Cards). */
async function openSettings(page: Page) {
  await signIn(page);
  const slug = new URL(page.url()).pathname.split("/")[2];
  await page.goto(`/app/${slug}/settings`);
  await expect(page.locator("h1").first()).toBeVisible();
}

test("page title and cards use the shared sizes", async ({ page }) => {
  await openSettings(page);
  const titleSize = await page
    .locator("h1")
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(titleSize).toBeGreaterThanOrEqual(26);
  // DESIGN_SYSTEM.md: PageHeader titles are 30px (26px on phones).
  expect(titleSize).toBeLessThanOrEqual(30);

  const card = page.locator('[data-slot="card"]').first();
  await expect(card).toBeVisible();
  expect(await card.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe("20px");
});

test("no sideways scroll at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openSettings(page);
  const { scroll, view } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(view);
});

test("the sidebar and the rail show a visible focus ring on navy", async ({ page }) => {
  for (const [width, selector] of [
    [1440, "[data-sidebar]"],
    [1024, "[data-rail]"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    if (width === 1440) await openSettings(page);
    else await page.reload();
    const first = page.locator(`${selector} a, ${selector} button`).first();
    await first.focus();
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const s = getComputedStyle(el);
      return {
        inside: !!el.closest("[data-sidebar], [data-rail]"),
        style: s.outlineStyle,
        color: s.outlineColor,
      };
    });
    expect(ring.inside).toBe(true);
    expect(ring.style).toBe("solid");
    // The ring is turquoise (--accent) on the navy sidebar, not the navy page ring. Polled: the
    // links' colour transition fades the outline in.
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.activeElement!).outlineColor))
      .toBe("rgb(32, 214, 190)");
  }
});
