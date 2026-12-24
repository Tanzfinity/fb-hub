import { grantAllModules } from "./support/grant-modules";
import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";

/**
 * Navy redesign review fix: the allergen chart and the issued event function sheet print light
 * (dark text on white) when the person uses the dark theme. The page is opened in the dark theme,
 * switched to print media, and every visible element inside the printed area is checked: its own
 * background, if it has one, is light, and its text reaches 4.5:1 against white.
 * Needs a signed-in owner account (E2E_OWNER_*) in a development project.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

async function signIn(page: Page, path: string) {
  await page.goto(path);
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** A date-time-local value a week ahead at the given hour. */
function inAWeek(hour: number): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString().slice(0, 16);
}

type Finding = { tag: string; text: string; background: string; color: string; ratio: number };

/** Visible elements under `selector` whose own background is dark or whose text is faint on white. */
async function darkOnPaper(page: Page, selector: string): Promise<Finding[]> {
  return page.evaluate((sel) => {
    // A canvas turns any colour the browser reports (rgb, color(), oklab …) into plain RGBA.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ink = canvas.getContext("2d", { willReadFrequently: true })!;
    const parse = (c: string) => {
      ink.clearRect(0, 0, 1, 1);
      ink.fillStyle = c;
      ink.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ink.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const ch = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
    };
    const root = document.querySelector(sel);
    if (!root) throw new Error(`No ${sel} on the page`);
    const out: Finding[] = [];
    for (const el of [root, ...root.querySelectorAll("*")]) {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (style.display === "none" || style.visibility === "hidden" || box.width === 0) continue;
      const bg = parse(style.backgroundColor);
      const fg = parse(style.color);
      const bgDark = bg.a > 0.5 && lum(bg) < 0.6;
      const ownText = [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "",
      );
      const ratio = 1.05 / (lum(fg) + 0.05);
      if (bgDark || (ownText && ratio < 4.5))
        out.push({
          tag: el.tagName.toLowerCase(),
          text: (el.textContent ?? "").trim().slice(0, 40),
          background: style.backgroundColor,
          color: style.color,
          ratio: Math.round(ratio * 10) / 10,
        });
    }
    return out;
  }, selector);
}

test("allergen chart and function sheet print dark text on white in the dark theme", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  await page.addInitScript(() => localStorage.setItem("fbhub-theme", "dark"));

  await test.step("owner creates a workspace with every module", async () => {
    await signIn(page, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Print Inn");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
  });

  await test.step("the allergen chart prints light", async () => {
    await page.goto(`/app/${slug}/allergens/chart`);
    await page.emulateMedia({ media: "screen" });
    // On screen the dark theme is on, so the check below proves the print switch.
    expect(await page.evaluate(() => getComputedStyle(document.body).color)).toBe(
      "rgb(248, 236, 238)", // --foreground, Sunrise dark (#F8ECEE)
    );
    await page.emulateMedia({ media: "print" });
    expect(await page.evaluate(() => getComputedStyle(document.body).color)).toBe(
      "rgb(20, 38, 61)", // --foreground, light theme (#14263D)
    );
    expect(await darkOnPaper(page, "main")).toEqual([]);
  });

  await test.step("the issued function sheet prints light", async () => {
    await page.emulateMedia({ media: "screen" });
    await page.goto(`/app/${slug}/events/new`);
    await page.getByLabel("Event name").fill("E2E print dinner");
    await page.getByLabel("Type of event").selectOption({ index: 1 });
    await page.getByLabel("Starts").fill(inAWeek(18));
    await page.getByLabel("Finishes").fill(inAWeek(23));
    await page.getByLabel("Expected guests").fill("40");
    await page.getByRole("button", { name: "Add booking" }).click();
    await page.waitForURL(new RegExp(`/app/${slug}/events/[0-9a-f-]{36}(\\?|$)`));
    const eventUrl = page.url().split("?")[0];
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Confirmed", { exact: true }).first()).toBeVisible();
    await page.goto(`${eventUrl}/sheet/edit`);
    await page.getByRole("button", { name: "Add a line" }).click();
    await page.getByLabel("Description").last().fill("Check the cake stand");
    await page.getByRole("button", { name: "Save working sheet" }).click();
    await expect(page.getByText("Working sheet saved.")).toBeVisible();
    await page.goto(`${eventUrl}?tab=sheet`);
    await page.getByRole("button", { name: "Issue to the team" }).click();
    await expect(page.getByText(/Function sheet issued/)).toBeVisible();

    await page.goto(`${eventUrl}/sheet`);
    await expect(page.locator("article").first()).toBeVisible();
    await page.emulateMedia({ media: "print" });
    expect(await darkOnPaper(page, "main")).toEqual([]);
    expect(await darkOnPaper(page, "article")).toEqual([]);
  });
});
