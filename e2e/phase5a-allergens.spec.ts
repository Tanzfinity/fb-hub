import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 5a: ingredients with the 14 allergens, a sub-recipe and a dish,
 * approval blocked until everything is checked, an approved version shown to
 * staff, change control ("Needs review" while the old version stays live),
 * re-approval, read confirmation, and the approved-only chart and CSV.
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
  await page.goto(`/app/${slug}/allergens/ingredients`);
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

test("Phase 5a: allergens, approval, change control and staff lookup", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const ownerCtx = await browser.newContext({ acceptDownloads: true });
  const page = await ownerCtx.newPage();
  const samCtx = await browser.newContext();
  const sam = await samCtx.newPage();
  const consoleErrors: string[] = [];
  for (const p of [page, sam])
    p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  let dishUrl = "";

  await test.step("owner creates a workspace with Allergen Management on", async () => {
    await signIn(page, owner, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Allergens");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    // Recommended for restaurants, so it is switched on with the workspace.
    await expect(page.getByRole("link", { name: "Allergens" }).first()).toBeVisible();
  });

  await test.step("supplier and ingredients with their 14 allergens", async () => {
    await page.goto(`/app/${slug}/allergens/suppliers`);
    await page.getByLabel("Name").fill("Fresh Foods Ltd");
    await page.getByRole("button", { name: "Add supplier" }).click();
    await expect(page.getByText("Supplier added.").last()).toBeVisible();

    await addIngredient(page, slug, "Plain flour");
    // A named cereal is required for "Contains".
    await page
      .getByRole("group", { name: "cereals containing gluten", exact: true })
      .getByText("Contains", { exact: true })
      .click();
    await page.getByRole("button", { name: "Save allergens" }).click();
    await expect(page.getByText(/Choose which ones for cereals containing gluten/)).toBeVisible();
    await setAllergens(page, {
      "cereals containing gluten": { status: "Contains", kinds: ["wheat"] },
    });
    await expect(page.getByText(/All 14 allergens checked/)).toBeVisible();

    await addIngredient(page, slug, "Butter");
    await setAllergens(page, { milk: { status: "Contains" } });

    // Apples stays unchecked for now.
    await addIngredient(page, slug, "Bramley apples");
    await expect(page.getByText("Not fully checked")).toBeVisible();
  });

  await test.step("sub-recipe and dish; approval blocked until everything is checked", async () => {
    await page.goto(`/app/${slug}/allergens/dishes`);
    await page.getByLabel("Name").fill("Shortcrust pastry");
    await page.getByText("This is a sub-recipe", { exact: true }).click();
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.waitForURL(`**/allergens/dishes/*`);
    await addLine(page, "Plain flour");
    await addLine(page, "Butter");

    await page.goto(`/app/${slug}/allergens/dishes`);
    await page.getByLabel("Name").fill("Apple pie");
    await page.getByLabel(/^Category/).fill("Desserts");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.waitForURL(`**/allergens/dishes/*`);
    dishUrl = new URL(page.url()).pathname;
    await addLine(page, "Shortcrust pastry", "Pastry");
    await addLine(page, "Bramley apples", "Filling");
    await expect(page.getByText("Cannot approve yet")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve and publish" })).toHaveCount(0);

    await page.getByRole("link", { name: "Bramley apples" }).click();
    await setAllergens(page, {});
    await page.goto(dishUrl);
    const suggestion = page.getByRole("table");
    await expect(suggestion.getByRole("row", { name: /^milk/ })).toContainText("Contains");
    await expect(
      suggestion.getByRole("row", { name: /^cereals containing gluten \(wheat\)/ }),
    ).toContainText("Plain flour");
    // Approval needs a person to confirm they checked it.
    await page.getByRole("button", { name: "Approve and publish" }).click();
    await expect(page.getByText("Tick the box to confirm you have checked it.")).toBeVisible();
    await page.getByText(/I have checked the suggested allergens/).click();
    await page.getByRole("button", { name: "Approve and publish" }).click();
    await expect(page.getByText("Version 1 approved and shown to staff.").last()).toBeVisible();
    await expect(page.getByText("Approved allergen information (version 1)")).toBeVisible();
    await shot(page, "5a-dish-approved");
  });

  await test.step("Sam joins as a team member and sees the approved information", async () => {
    await page.goto(`/app/${slug}/settings/people`);
    await page.getByLabel("Their email address").fill(staff.email);
    await page.getByLabel("Role").selectOption({ label: "Team member" });
    await page.getByLabel("Property", { exact: true }).selectOption({ label: "Main site" });
    await page.getByRole("button", { name: "Create invitation link" }).click();
    const invite = await page.getByLabel("Invitation link").inputValue();
    await signIn(sam, staff, `/sign-in?next=${encodeURIComponent(new URL(invite).pathname)}`);
    await sam.waitForURL("**/invite/**");
    await sam.getByRole("button", { name: "Accept invitation" }).click();
    await sam.waitForURL(`**/app/${slug}`);

    await sam.goto(`/app/${slug}/allergens`);
    await expect(sam.getByText(/Always check with the kitchen or a manager/)).toBeVisible();
    const pie = sam.getByRole("link", { name: /Apple pie/ });
    await expect(pie).toContainText("cereals containing gluten (wheat), milk");
    await expect(sam.getByRole("tab", { name: "Ingredients" })).toHaveCount(0);
    await expect(sam.getByRole("link", { name: "Ingredients" })).toHaveCount(0);
    await shot(sam, "5a-staff-lookup");
    // Staff cannot open sub-recipes or manager pages.
    await sam.goto(`/app/${slug}/allergens/ingredients`);
    await expect(sam.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  await test.step("a change marks the dish Needs review; staff keep the approved version", async () => {
    await page.goto(`/app/${slug}/allergens/ingredients`);
    await page.getByRole("link", { name: /Butter/ }).click();
    await setAllergens(page, {
      milk: { status: "Contains" },
      "tree nuts": {
        status: "May contain",
        kinds: ["almond"],
        note: "Supplier: made on a line that handles almonds",
      },
    });
    await page.goto(dishUrl);
    await expect(page.getByText("Needs review", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Allergens changed for Butter/)).toBeVisible();

    await sam.goto(`/app/${slug}/allergens`);
    const pie = sam.getByRole("link", { name: /Apple pie/ });
    await expect(pie).toContainText("Needs review");
    await expect(pie).not.toContainText("tree nuts");
  });

  await test.step("re-approval publishes version 2; staff confirm they read it", async () => {
    await page.goto(`/app/${slug}/actions`);
    await expect(page.getByText("Allergen information to review").first()).toBeVisible();
    await page.goto(dishUrl);
    await page.getByLabel(/^Approval note/).fill("Butter supplier may contain almonds");
    await page.getByText(/I have checked the suggested allergens/).click();
    await page.getByRole("button", { name: "Approve and publish" }).click();
    await expect(page.getByText("Version 2 approved and shown to staff.").last()).toBeVisible();

    await sam.goto(`/app/${slug}/allergens`);
    const pie = sam.getByRole("link", { name: /Apple pie/ });
    await expect(pie).toContainText("Changed");
    await expect(pie).toContainText("tree nuts (almond)");
    await sam.goto(`/app/${slug}/actions`);
    await expect(sam.getByText("Allergen change to read").first()).toBeVisible();
    await sam.goto(dishUrl);
    await sam.getByRole("button", { name: "I have read this" }).click();
    await expect(sam.getByText(/You confirmed reading this/)).toBeVisible();
    await sam.goto(`/app/${slug}/allergens`);
    await expect(sam.getByRole("link", { name: /Apple pie/ })).not.toContainText("Changed");
  });

  await test.step("approved-only chart and CSV", async () => {
    await page.goto(`/app/${slug}/allergens/chart`);
    const row = page.getByRole("row", { name: /Apple pie/ });
    await expect(row).toContainText("version 2");
    await expect(
      page.getByRole("columnheader", { name: "Sulphur dioxide and sulphites" }),
    ).toBeVisible();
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
  await samCtx.close();
  // The staff "Page not found" check above logs an expected 404.
  expect(consoleErrors.filter((e) => !e.includes("404"))).toEqual([]);
});
