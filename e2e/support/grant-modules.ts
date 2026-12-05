import { expect, test, type Page } from "@playwright/test";

/**
 * Module plans (05/12/2026): a new workspace starts with no modules until the platform admin
 * grants them. The specs that build a fresh workspace call this straight after creating it.
 * The signed-in account must be a platform admin while the tests run (E2E_PLATFORM_ADMIN=1;
 * granted and removed by the test runner, never left in place).
 *
 * Granting switches each module on (once what it depends on is on), so the workspace ends up
 * with every available module granted and on.
 */
export async function grantAllModules(page: Page, slug: string, modules?: string[]) {
  test.skip(
    !process.env.E2E_PLATFORM_ADMIN,
    "Set E2E_PLATFORM_ADMIN=1 (owner temporarily a platform admin) to run.",
  );
  await openBusiness(page, slug);
  const select = page.getByLabel("Module", { exact: true });
  // Some modules need another granted first ("Grant Staff Management first."), so keep going
  // round the list until every one is granted.
  for (let round = 0; round < 25; round++) {
    if (await page.getByText("Every available module is granted.").count()) break;
    const options = await select.locator("option").allTextContents();
    const wanted = modules ? options.filter((o) => modules.includes(o)) : options;
    if (wanted.length === 0) break;
    let granted = false;
    for (const name of wanted) {
      await select.selectOption({ label: name });
      await page.getByRole("button", { name: "Grant module" }).click();
      const done = page.getByText("Module granted.");
      const refused = page.getByText(/^Grant .+ first\.$/);
      await expect(done.or(refused).first()).toBeVisible();
      if (await done.count()) {
        granted = true;
        break;
      }
    }
    if (!granted) throw new Error("No module could be granted.");
    await page.reload();
  }
}

/** Opens a business's admin page, found by its workspace address. */
export async function openBusiness(page: Page, slug: string) {
  await page.goto(`/admin/businesses?q=${encodeURIComponent(slug)}`);
  // The address is unique, so the search leaves one business.
  await page.locator("tbody tr").first().getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Plan and modules" })).toBeVisible();
}
