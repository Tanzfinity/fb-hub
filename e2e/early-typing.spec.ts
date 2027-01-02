import { expect, test } from "@playwright/test";
import { owner } from "./support/business";

/** Somebody on a slow phone starts typing before the page has started. Needs an account that may create a business. */
test("what is typed while the page is starting stays", async ({ page }) => {
  test.skip(!owner.email, "needs E2E_OWNER_* test accounts");
  await page.goto("/sign-in?next=/onboarding");
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/onboarding");
  await page.waitForLoadState("networkidle");

  // The page again, with its scripts held back until the name is typed.
  let start = () => {};
  const typed = new Promise<void>((resolve) => (start = resolve));
  await page.route("**/_next/static/**/*.js", async (route) => {
    await typed;
    await route.continue();
  });
  await page.goto("/onboarding", { waitUntil: "commit" });
  const name = page.getByLabel("Business or group name");
  await name.pressSequentially("The Early Bird");
  start();

  // The web address follows the name once the page has started, and a change elsewhere keeps the name.
  const address = page.getByLabel("Workspace web address");
  await expect(address).toHaveValue("the-early-bird");
  await address.fill("early-bird-2");
  await expect(name).toHaveValue("The Early Bird");
});
