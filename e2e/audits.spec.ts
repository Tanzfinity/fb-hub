import { expect } from "@playwright/test";
import { test } from "./support/test";
import { newBusiness, owner, watchErrors } from "./support/business";

/** Audits: write a template, run it, submit it. The rules are in supabase/tests/audits_test.sql. */
test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

test("Audits: a template is written, run and submitted, and a fail makes an action", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const base = await newBusiness(page, "E2E Audits", ["Audits and Inspections"]);
  const main = page.getByRole("main");

  await test.step("write a template with two questions", async () => {
    await page.goto(`${base}/audits/templates/new`);
    await page.locator("#tpl-name").fill("Bar walk-round");
    await page.locator("#q-label-q0").fill("Is the bar clean?");
    await page.getByRole("button", { name: "Add question" }).click();
    await page.getByLabel("Question", { exact: true }).last().fill("Are the glasses polished?");
    await page.getByRole("button", { name: "Save template" }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/new"));
  });

  await test.step("run it: one pass, one fail", async () => {
    await page.goto(`${base}/audits`);
    await main.getByRole("button", { name: "Start audit" }).first().click();
    await page.waitForURL(/\/audits\/runs\/[0-9a-f-]{36}/);
    const clean = page.getByRole("group", { name: /Is the bar clean/ });
    const glasses = page.getByRole("group", { name: /Are the glasses polished/ });
    await clean.getByRole("button", { name: "Pass" }).click();
    await glasses.getByRole("button", { name: "Fail" }).click();
    await page.getByLabel("What is wrong?").fill("Water marks on the wine glasses");
    await page.getByLabel("What is wrong?").blur();
    await expect(page.getByText("Saved", { exact: true })).toHaveCount(2);
    await page.getByRole("button", { name: "Submit audit" }).click();
    await expect(main.getByText("50%").first()).toBeVisible();
    await expect(main.getByText("Water marks on the wine glasses").first()).toBeVisible();
  });

  await test.step("the fail is on the list of actions", async () => {
    await page.goto(`${base}/audits/actions`);
    await expect(main.getByText(/glasses/).first()).toBeVisible();
  });
  expect(errors).toEqual([]);
});
