import { expect } from "@playwright/test";
import { test } from "./support/test";

/**
 * Access by approval (02/12/2026): visitors request access, unapproved people
 * cannot create a workspace, and only platform admins can open /admin.
 * Uses E2E_STAFF_* (an account WITHOUT an access grant).
 */
const staff = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
};

test.skip(!staff.email, "Set E2E_STAFF_* to run the end-to-end tests.");

test("Access: request form, waiting screen and admin protection", async ({ page }) => {
  await test.step("the landing page offers the demo and access, not sign-up", async () => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /^Try the live demo/ }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Request access" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Get started|Create your workspace/ })).toHaveCount(
      0,
    );
  });

  await test.step("a visitor requests access", async () => {
    await page.goto("/request-access");
    await page.getByLabel("Business name").fill("E2E Test Inn");
    await page.getByLabel("Your name").fill("Pat Tester");
    await page.getByLabel("Work email").fill(`e2e-request-${Date.now()}@fbhub.test`);
    // The page's spam check runs while the form is filled in; it is refused under 3 seconds.
    await expect(page.locator("button[type=submit]", { hasText: "Send request" })).toBeEnabled({
      timeout: 30_000,
    });
    await page.waitForTimeout(3_000);
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByText("Thank you, we've got your request")).toBeVisible();
  });

  await test.step("an unapproved account sees the waiting screen", async () => {
    await page.goto("/sign-in?next=/onboarding");
    await page.getByLabel("Email address").fill(staff.email);
    await page.getByLabel("Password").fill(staff.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/onboarding");
    await expect(page.getByText("Your access isn't set up yet")).toBeVisible();
    await expect(page.getByLabel("Business or group name")).toHaveCount(0);
  });

  await test.step("only platform admins can open the admin page", async () => {
    const res = await page.goto("/admin");
    expect(res?.status()).toBe(404);
  });
});
