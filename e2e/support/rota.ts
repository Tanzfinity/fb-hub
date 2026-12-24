import { expect, type Page } from "@playwright/test";

/** Opens the rota's "Add a shift" panel: on a wide week it waits behind the link in the tools bar. */
export async function openAddShift(page: Page) {
  const who = page.getByLabel("Who");
  await expect(async () => {
    if (await who.isVisible()) return;
    const link = page.getByRole("link", { name: "Add a shift", exact: true });
    if (await link.isVisible()) await link.click();
    else await page.locator("summary").getByText("Add a shift", { exact: true }).click();
    await expect(who).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}
