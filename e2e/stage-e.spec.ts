import { expect, test, type Page } from "@playwright/test";
import { grantAllModules } from "./support/grant-modules";

/** Redesign Stage E: reports, the CSV download and who can see them. */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const staff = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
};

test.skip(
  !owner.email || !staff.email,
  "Set E2E_OWNER_* and E2E_STAFF_* to run the end-to-end tests.",
);

async function signIn(page: Page, who: { email: string; password: string }, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("Stage E: reports and CSV download", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, staffPage])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await test.step("owner creates a workspace and invites a team member", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Reports Inn");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    await page.goto(`/app/${slug}/settings/people`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Team member" });
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();
    await signIn(staffPage, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await staffPage.waitForURL("**/invite/**");
    await staffPage.getByRole("button", { name: "Accept invitation" }).click();
    // First visit only: accept the acceptable use policy (one-time notice).
    await staffPage.waitForURL(/\/(account\/terms|app\/)/);
    if (staffPage.url().includes("/account/terms")) {
      await staffPage.getByLabel(/I have read and agree/).check();
      await staffPage.getByRole("button", { name: "Accept and continue" }).click();
    }
    await staffPage.waitForURL(`**/app/${slug}`);
  });

  await test.step("the owner opens Reports from the menu and switches period", async () => {
    await page.goto(`/app/${slug}`);
    // Intelligence opens its own dashboard; Reports is one of its tabs (owner, 11/12/2026).
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Intelligence & Reports", exact: true })
      .click();
    await page.waitForURL(`**/app/${slug}/areas/intelligence`);
    await page
      .getByRole("navigation", { name: "Intelligence & Reports sections" })
      .getByRole("link", { name: "Reports", exact: true })
      .click();
    await page.waitForURL(`**/app/${slug}/reports`);
    await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Open Operations summary" }).click();
    await page.waitForURL(`**/app/${slug}/reports/operations?**`);
    await expect(page.getByRole("heading", { name: "Operations report" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Checklists and temperatures" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "How to read this report" })).toBeVisible();
    await page.getByRole("link", { name: "Last month" }).click();
    await expect(page.getByRole("link", { name: "Last month" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const xlsx = await page.request.get(`/app/${slug}/reports/operations/download?format=xlsx`);
    expect(xlsx.status()).toBe(200);
    // The older summary page keeps its own periods.
    await page.goto(`/app/${slug}/reports/summary`);
    await page.getByRole("link", { name: "Last 30 days" }).click();
    await expect(page.getByRole("link", { name: "Last 30 days" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.getByRole("link", { name: "Since you started" }).click();
    await page.waitForURL(/period=all/);
    await expect(page.getByText(/Your reports go back to/)).toBeVisible();
  });

  await test.step("the CSV downloads", async () => {
    const res = await page.request.get(`/app/${slug}/reports/export?period=30`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/csv");
    expect(await res.text()).toContain("Checklists due");
  });

  expect(consoleErrors).toEqual([]);

  await test.step("team members cannot see the operations reports", async () => {
    // The hub may still offer them the allergen chart; never the operations summary.
    await staffPage.goto(`/app/${slug}/reports`);
    await expect(staffPage.getByRole("link", { name: "Open Operations summary" })).toHaveCount(0);
    await staffPage.goto(`/app/${slug}/reports/operations`);
    await expect(staffPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    expect(
      (await staffPage.request.get(`/app/${slug}/reports/operations/download?format=csv`)).status(),
    ).toBe(404);
    await staffPage.goto(`/app/${slug}/reports/summary`);
    await expect(staffPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    expect((await staffPage.request.get(`/app/${slug}/reports/export`)).status()).toBe(404);
  });

  await ownerCtx.close();
  await staffCtx.close();
});
