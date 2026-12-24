import { grantAllModules } from "./support/grant-modules";
import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";

/**
 * Hotel PMS (Guestline RezLynx), 06/12/2026: practice set-up in Settings → Integrations,
 * Sync now (and its once-a-minute limit), and the practice figures on Today, the rota board
 * and the week plan. Practice mode never contacts Guestline, so this runs without credentials.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

async function signIn(page: Page, who: { email: string; password: string }, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("Hotel PMS: practice figures, Sync now and the figures on Today and the rota", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("owner creates a hotel workspace with the Hotel PMS module", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E PMS Hotel");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Hotel", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main hotel");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug, ["Hotel PMS", "Rota"]);
  });

  await test.step("Settings → Integrations: switch on practice figures and sync", async () => {
    await page.goto(`/app/${slug}/settings/integrations`);
    await expect(page.getByRole("heading", { name: "Hotel PMS" })).toBeVisible();
    await expect(page.getByText("Not set up")).toBeVisible();
    await page.getByRole("button", { name: "Use practice figures" }).click();
    await expect(page.getByText(/Practice figures switched on/)).toBeVisible();

    await page.getByRole("button", { name: "Sync now" }).click();
    await expect(page.getByText("Practice figures updated.")).toBeVisible();
    await expect(page.getByText(/: Synced/).first()).toBeVisible();

    // A second Sync now within a minute is refused with the fixed message.
    await page.getByRole("button", { name: "Sync now" }).click();
    await expect(page.getByText("Wait a minute before syncing again")).toBeVisible();

    await page
      .getByLabel(/^Rooms to sell/)
      .last()
      .fill("48");
    await page.getByRole("button", { name: "Save rooms" }).click();
    await expect(page.getByText("Rooms to sell saved.")).toBeVisible();
  });

  await test.step("Today shows the practice figures with occupancy", async () => {
    await page.goto(`/app/${slug}/today`);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Rooms and guests" })).toBeVisible();
    await expect(main.getByText("Practice figures").first()).toBeVisible();
    await expect(main.getByText("Arrivals today")).toBeVisible();
    await expect(main.getByText("Departures today")).toBeVisible();
    await expect(main.getByText(/of which still to leave/)).toBeVisible();
    await expect(main.getByText(/^Arrivals tomorrow: /)).toBeVisible();
    await expect(main.getByText(/^\d+%$/).first()).toBeVisible();
    await expect(main.getByText(/^Synced \d{2}:\d{2}$/).first()).toBeVisible();
  });

  await test.step("the rota and the week plan show the hotel figures, read-only", async () => {
    // The hotel line sits on the phone's day list; the wide week shows the "Practice" notice.
    const wide = page.viewportSize();
    await page.goto(`/app/${slug}/rota`);
    await page.locator("summary").filter({ hasText: "Practice" }).click();
    await expect(page.getByText(/Practice figures: the hotel figures on this rota/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page
        .getByText(/In house \d+ · Arr \d+ · Dep \d+/)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    if (wide) await page.setViewportSize(wide);

    await page.goto(`/app/${slug}/rota/week-plan`);
    await expect(page.getByText("Hotel figures")).toBeVisible();
    await expect(page.getByText("Practice figures").first()).toBeVisible();
  });

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
