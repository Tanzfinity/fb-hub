import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Phase 5a: only the Head Chef changes allergen information. The owner appoints
 * a Head Chef (Sam) and is otherwise read-only. Sam records ingredients with the
 * 14 allergens, a sub-recipe and a dish; approval is blocked until everything is
 * checked; the approved version is shown to everyone else; a change marks the
 * dish "Needs review" while the old version stays live; re-approval; the owner
 * confirms reading it; and the approved-only chart and CSV.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const staff = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
};
const shots = process.env.E2E_SCREENSHOT_DIR;

test.skip(
  !owner.email || !staff.email,
  "Set E2E_OWNER_* and E2E_STAFF_* to run the end-to-end tests.",
);

const NAMES = [
  "celery",
  "cereals containing gluten",
  "crustaceans",
  "eggs",
  "fish",
  "lupin",
  "milk",
  "molluscs",
  "mustard",
  "peanuts",
  "sesame",
  "soybeans",
  "sulphur dioxide and sulphites",
  "tree nuts",
];

async function signIn(page: Page, who: { email: string; password: string }, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

/** Sets all 14 allergens: "Not present" unless listed. */
async function setAllergens(
  page: Page,
  set: Record<string, { status: "Contains" | "May contain"; kinds?: string[]; note?: string }>,
) {
  for (const name of NAMES) {
    const group = page.getByRole("group", { name, exact: true });
    const s = set[name];
    await group.getByText(s?.status ?? "Not present", { exact: true }).click();
    for (const k of s?.kinds ?? []) await group.getByText(k, { exact: true }).click();
    if (s?.note) await group.getByRole("textbox").fill(s.note);
  }
  await page.getByRole("button", { name: "Save allergens" }).click();
  await expect(page.getByText("Allergens saved.").last()).toBeVisible();
}

async function addIngredient(page: Page, slug: string, name: string) {
  await page.goto(`/app/${slug}/allergens/ingredients?new=ingredient`);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel(/^Supplier/).selectOption({ label: "Fresh Foods Ltd" });
  await page.getByRole("button", { name: "Add ingredient" }).click();
  await page.waitForURL(`**/allergens/ingredients/*`);
}

async function addLine(page: Page, label: string, component?: string) {
  const select = page.getByLabel("Ingredient or sub-recipe");
  const option = select.locator("option").filter({ hasText: label }).first();
  await select.selectOption((await option.getAttribute("value")) ?? "");
  if (component) await page.getByLabel(/^Part of the dish/).fill(component);
  await page.getByRole("button", { name: "Add to recipe" }).click();
  await expect(page.getByRole("button", { name: `Remove ${label}` })).toBeVisible();
}

test("Phase 5a: Head Chef keeps allergens; everyone else reads, confirms and prints", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext({ acceptDownloads: true });
  const page = await ownerCtx.newPage();
  const chefCtx = await browser.newContext();
  const chef = await chefCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, chef])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  let dishUrl = "";

  await test.step("owner creates a workspace and is read-only for allergens", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Allergens");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);
    // Recommended for restaurants, so it is switched on with the workspace.
    // Allergens is in the Food & Beverage menu in the header (24/12/2026).
    await page
      .locator("[data-top-header]")
      .getByRole("button", { name: "Food & Beverage", exact: true })
      .click();
    await expect(page.locator("#header-menu-fnb").locator('a[href$="/allergens"]')).toBeVisible();

    await page.goto(`/app/${slug}/allergens`);
    await expect(page.getByText("Only the Head Chef changes allergen information")).toBeVisible();
    await expect(page.getByRole("link", { name: "Dishes" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Ingredients" })).toHaveCount(0);
    await page.goto(`/app/${slug}/allergens/dishes`);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
  });

  await test.step("owner appoints Sam as Head Chef", async () => {
    await page.goto(`/app/${slug}/settings/people?new=person`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Head Chef" });
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();
    await signIn(chef, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await chef.waitForURL("**/invite/**");
    await chef.getByRole("button", { name: "Accept invitation" }).click();
    // First visit only: accept the acceptable use policy (one-time notice).
    await chef.waitForURL(/\/(account\/terms|app\/)/);
    if (chef.url().includes("/account/terms")) {
      await chef.getByLabel(/I have read and agree/).check();
      await chef.getByRole("button", { name: "Accept and continue" }).click();
    }
    await chef.waitForURL(`**/app/${slug}`);
  });

  await test.step("Head Chef adds a supplier and ingredients with their 14 allergens", async () => {
    await chef.goto(`/app/${slug}/allergens/suppliers?new=supplier`);
    await chef.getByLabel("Name").fill("Fresh Foods Ltd");
    await chef.getByRole("button", { name: "Add supplier" }).click();
    await expect(chef.getByText("Supplier added.").last()).toBeVisible();

    await addIngredient(chef, slug, "Plain flour");
    // A named cereal is required for "Contains".
    await chef
      .getByRole("group", { name: "cereals containing gluten", exact: true })
      .getByText("Contains", { exact: true })
      .click();
    await chef.getByRole("button", { name: "Save allergens" }).click();
    await expect(chef.getByText(/Choose which ones for cereals containing gluten/)).toBeVisible();
    await setAllergens(chef, {
      "cereals containing gluten": { status: "Contains", kinds: ["wheat"] },
    });
    await expect(chef.getByText(/All 14 allergens checked/)).toBeVisible();

    await addIngredient(chef, slug, "Butter");
    await setAllergens(chef, { milk: { status: "Contains" } });

    // Apples stays unchecked for now.
    await addIngredient(chef, slug, "Bramley apples");
    await expect(chef.getByText("Not fully checked")).toBeVisible();
  });

  await test.step("sub-recipe and dish; approval blocked until everything is checked", async () => {
    await chef.goto(`/app/${slug}/allergens/dishes?new=dish`);
    await chef.getByLabel("Name").fill("Shortcrust pastry");
    await chef.getByText("This is a sub-recipe", { exact: true }).click();
    await chef.getByRole("button", { name: "Add", exact: true }).click();
    await chef.waitForURL(`**/allergens/dishes/*`);
    await addLine(chef, "Plain flour");
    await addLine(chef, "Butter");

    await chef.goto(`/app/${slug}/allergens/dishes?new=dish`);
    await chef.getByLabel("Name").fill("Apple pie");
    await chef.getByLabel(/^Category/).fill("Desserts");
    await chef.getByRole("button", { name: "Add", exact: true }).click();
    await chef.waitForURL(`**/allergens/dishes/*`);
    dishUrl = new URL(chef.url()).pathname;
    await addLine(chef, "Shortcrust pastry", "Pastry");
    await addLine(chef, "Bramley apples", "Filling");
    await expect(chef.getByText("Cannot approve yet")).toBeVisible();
    await expect(chef.getByRole("button", { name: "Approve and publish" })).toHaveCount(0);

    await chef.getByRole("link", { name: "Bramley apples" }).click();
    await setAllergens(chef, {});
    await chef.goto(dishUrl);
    const suggestion = chef.getByRole("table");
    await expect(suggestion.getByRole("row", { name: /^milk/ })).toContainText("Contains");
    await expect(
      suggestion.getByRole("row", { name: /^cereals containing gluten \(wheat\)/ }),
    ).toContainText("Plain flour");
    // Approval needs a person to confirm they checked it.
    await chef.getByRole("button", { name: "Approve and publish" }).click();
    await expect(chef.getByText("Tick the box to confirm you have checked it.")).toBeVisible();
    await chef.getByText(/I have checked the suggested allergens/).click();
    await chef.getByRole("button", { name: "Approve and publish" }).click();
    await expect(chef.getByText("Version 1 approved and shown to staff.").last()).toBeVisible();
    await expect(chef.getByText("Approved allergen information (version 1)")).toBeVisible();
    await shot(chef, "5a-dish-approved");
  });

  await test.step("owner sees the approved information but cannot change it", async () => {
    await page.goto(`/app/${slug}/allergens`);
    await expect(page.getByText(/Always check with the kitchen or a manager/)).toBeVisible();
    const pie = page.getByRole("link", { name: /Apple pie/ });
    await expect(pie).toContainText("cereals containing gluten (wheat), milk");
    await shot(page, "5a-owner-lookup");
    await page.goto(dishUrl);
    await expect(
      page.getByRole("heading", { name: "Approved allergen information (version 1)" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve and publish" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add to recipe" })).toHaveCount(0);
    await page.goto(`/app/${slug}/allergens/ingredients`);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
  });

  await test.step("a change marks the dish Needs review; others keep the approved version", async () => {
    await chef.goto(`/app/${slug}/allergens/ingredients`);
    await chef.getByRole("link", { name: /Butter/ }).click();
    await setAllergens(chef, {
      milk: { status: "Contains" },
      "tree nuts": {
        status: "May contain",
        kinds: ["almond"],
        note: "Supplier: made on a line that handles almonds",
      },
    });
    await chef.goto(dishUrl);
    await expect(chef.getByText("Needs review", { exact: true }).first()).toBeVisible();
    await expect(chef.getByText(/Allergens changed for Butter/)).toBeVisible();

    await page.goto(`/app/${slug}/allergens`);
    const pie = page.getByRole("link", { name: /Apple pie/ });
    await expect(pie).toContainText("Needs review");
    await expect(pie).not.toContainText("tree nuts");
  });

  await test.step("re-approval publishes version 2; the owner confirms reading it", async () => {
    await chef.goto(`/app/${slug}/actions`);
    await expect(chef.getByText("Allergen information to review").first()).toBeVisible();
    await chef.goto(dishUrl);
    await chef.getByLabel(/^Approval note/).fill("Butter supplier may contain almonds");
    await chef.getByText(/I have checked the suggested allergens/).click();
    await chef.getByRole("button", { name: "Approve and publish" }).click();
    await expect(chef.getByText("Version 2 approved and shown to staff.").last()).toBeVisible();

    await page.goto(`/app/${slug}/allergens`);
    const pie = page.getByRole("link", { name: /Apple pie/ });
    await expect(pie).toContainText("Changed");
    await expect(pie).toContainText("tree nuts (almond)");
    await page.goto(`/app/${slug}/actions`);
    await expect(page.getByText("Allergen change to read").first()).toBeVisible();
    await page.goto(dishUrl);
    await page.getByRole("button", { name: "I have read this" }).click();
    await expect(page.getByText(/You confirmed reading this/)).toBeVisible();
    await page.goto(`/app/${slug}/allergens`);
    await expect(page.getByRole("link", { name: /Apple pie/ })).not.toContainText("Changed");
  });

  await test.step("owner prints the approved-only chart and downloads the CSV", async () => {
    await page.goto(`/app/${slug}/allergens/chart`);
    const row = page.getByRole("row", { name: /Apple pie/ });
    await expect(row).toContainText("version 2");
    await expect(
      page.getByRole("columnheader", { name: "Sulphur dioxide and sulphites" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
    await shot(page, "5a-chart");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Download CSV" }).click(),
    ]);
    const fs = await import("node:fs/promises");
    const csv = await fs.readFile((await download.path())!, "utf8");
    expect(csv).toContain("Apple pie");
    expect(csv).toContain("Contains (wheat)");
    expect(csv).toContain("May contain (almond)");
    expect(csv).toContain("Always check with the kitchen");
  });

  await ownerCtx.close();
  await chefCtx.close();
  // The "Page not found" and "You don't have access" checks above log an expected 404 or React error #441.
  expect(
    consoleErrors.filter((e) => !e.includes("404") && !e.includes("React error #441")),
  ).toEqual([]);
});
