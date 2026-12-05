import { expect, type Page } from "@playwright/test";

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
  // Fail loudly: a skipped spec would look like a pass in a run that forgot the flag.
  if (!process.env.E2E_PLATFORM_ADMIN) {
    throw new Error(
      "This spec needs E2E_PLATFORM_ADMIN=1 (the owner test account temporarily a platform admin) to grant modules.",
    );
  }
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
      granted = (await done.count()) > 0;
      // Start each attempt from a fresh page, so an earlier refusal cannot be read as this one's.
      await page.reload();
      if (granted) break;
    }
    if (!granted) throw new Error("No module could be granted.");
  }
}

/** Opens a business's admin page, found by its workspace address. */
export async function openBusiness(page: Page, slug: string) {
  await page.goto(`/admin/businesses?q=${encodeURIComponent(slug)}`);
  // The address is unique, so the search leaves one business.
  await page.locator("tbody tr").first().getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Plan and modules" })).toBeVisible();
}
