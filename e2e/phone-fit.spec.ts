import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";

/**
 * Faults found by the screen check (01/01/2027): words cut or squeezed on a phone, pages that
 * scroll sideways, a refused save nobody sees, and the focus lost after a button.
 * Only reads, but for a form that is refused. Needs the showcase demo and its owner (see
 * print-tables.spec.ts for the settings).
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const business = process.env.E2E_PRINT_BUSINESS ?? "";
const app = `/app/${business}`;

test.skip(
  !owner.email || !business,
  "Set E2E_OWNER_* and E2E_PRINT_BUSINESS to run the phone tests.",
);

async function open(page: Page, path: string, width = 360) {
  await page.setViewportSize({ width, height: 780 });
  await page.goto(path);
  if (!new URL(page.url()).pathname.startsWith("/sign-in")) return;
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
  await page.goto(path);
}

/** The property with the rooms and the most handovers; the demo opens at the first by name. */
async function chooseProperty(page: Page, name: string) {
  const choice = page.locator("select").filter({ hasText: name }).first();
  if ((await choice.locator("option:checked").innerText()) === name) return;
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST"),
    choice.selectOption({ label: name }),
  ]);
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Words that end in "…", and rows whose words are in a narrow column beside a long status. */
const cutOrSqueezed = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>("main *")) {
      if (!e.checkVisibility()) continue;
      const style = getComputedStyle(e);
      if (style.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1)
        bad.push(`cut: ${e.innerText}`);
      const first = e.firstElementChild as HTMLElement | null;
      if (style.display !== "flex" || e.children.length < 2 || !first) continue;
      const box = first.getBoundingClientRect();
      if (e.clientWidth > 220 && box.width > 0 && box.width < 135 && box.height > 70)
        if (first.innerText?.trim().length > 18) bad.push(`squeezed: ${first.innerText}`);
    }
    return bad;
  });

for (const path of ["/handovers", "/housekeeping"]) {
  test(`${path}: nothing is cut or squeezed at a busy property at 360 px`, async ({ page }) => {
    await open(page, app + path);
    await chooseProperty(page, "Oakmere House");
    await page.goto(app + path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await cutOrSqueezed(page)).toEqual([]);
    expect(await sideways(page)).toBe(0);
  });
}

for (const path of [
  "/maintenance/equipment",
  "/checklists/history",
  "/rota/today",
  "/today",
  "/staff",
  "/settings/people",
]) {
  test(`${path}: nothing is cut or squeezed at 360 px`, async ({ page }) => {
    await open(page, app + path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await cutOrSqueezed(page)).toEqual([]);
    expect(await sideways(page)).toBe(0);
  });
}

for (const [path, width] of [
  ["/requests", 320],
  ["/rota", 320],
  ["/rota/range", 320],
  ["/staff/pay/bands", 768],
] as const) {
  test(`${path} does not scroll sideways at ${width} px`, async ({ page }) => {
    await open(page, app + path, width);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
}

test("opening hours show whole times at 360 px", async ({ page }) => {
  await open(page, `${app}/rota/planning?tab=opening`);
  const widths = await page
    .locator('input[type="time"][name^="opens_"]')
    .evaluateAll((all) => all.map((e) => e.clientWidth));
  expect(widths.length).toBe(7);
  // "12:00 PM" and the clock button need about 120 px.
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(120);
});

test("the rota's print preview keeps its day columns apart at 360 px", async ({ page }) => {
  await open(page, `${app}/rota/print`);
  const spill = await page
    .locator(".paper td > *, .paper th")
    .evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth + 2).length);
  expect(spill).toBe(0);
  expect(await sideways(page)).toBe(0);
});

test("Help: Sign in does not cover the logo at 360 px", async ({ page }) => {
  await open(page, "/help");
  const logo = await page.locator('header a[href="/"] .font-display').boundingBox();
  const signIn = await page.locator('header a[href="/sign-in"]').boundingBox();
  expect(logo!.x + logo!.width).toBeLessThan(signIn!.x);
});

test("a tab keeps the place on the page", async ({ page }) => {
  await open(page, `${app}/staff/hiring`);
  const tabs = page.locator("main nav").filter({ has: page.locator('a[href*="/staff/hiring"]') });
  const other = tabs.locator("a:not([aria-current])").first();
  await other.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top - 100));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(50);
  const href = await other.getAttribute("href");
  await other.click();
  await page.waitForURL((url) => url.pathname + url.search === href);
  await expect(page.locator(`main nav a[href="${href}"]`)).toHaveAttribute("aria-current", "page");
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(40);
});

test("the search page lists pages by the words people use", async ({ page }) => {
  await open(page, `${app}/search?q=holiday`);
  await expect(page.getByRole("heading", { name: "Pages" })).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: /Leave and absence/ })).toBeVisible();
});

test("a refused save is on the screen on a long phone form", async ({ page }) => {
  await open(page, `${app}/events/new`);
  await page.locator('[name="title"]').fill("Refused on purpose");
  await page.locator('[name="guests"]').fill("10");
  await page.locator('[name="startsAt"]').fill("2030-06-01T18:00");
  // It ends before it starts: nothing is saved.
  await page.locator('[name="endsAt"]').fill("2030-06-01T12:00");
  await page.locator('form:has([name="title"]) button[type="submit"]').last().click();
  const error = page.locator('main [role="alert"]').first();
  await expect(error).toBeVisible();
  await expect(error).toBeInViewport();
  expect(new URL(page.url()).pathname).toBe(`${app}/events/new`);
});

test("Notifications counts every unread one, as My work does", async ({ page }) => {
  await open(page, `${app}/inbox`);
  const updates = await page.locator('main nav a[href$="tab=updates"]').innerText();
  const all = Number(/\d+/.exec(updates)?.[0] ?? 0);
  // The page lists 50; the demo's owner has more.
  expect(all).toBeGreaterThan(50);
  await page.goto(`${app}/notifications`);
  await expect(page.getByText(`${all} unread`, { exact: true })).toBeVisible();
});
