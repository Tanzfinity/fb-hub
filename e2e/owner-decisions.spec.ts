import fs from "node:fs";
import path from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";
import { watchErrors } from "./support/business";
import { test } from "./support/test";

/**
 * The owner's decisions of 30/12/2026, on the local app only (scripts/local-app): its people are in
 * <run dir>/users.json, and it writes in the example business.
 *   LOCAL_APP_RUN_DIR=… E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test e2e/owner-decisions.spec.ts --trace off
 */
type Person = { key: string; email: string; password: string; business: string; name: string };
const file = path.join(process.env.LOCAL_APP_RUN_DIR ?? "", "users.json");
const ready = !!process.env.LOCAL_APP_RUN_DIR && fs.existsSync(file);
test.skip(!ready, "needs the local app: set LOCAL_APP_RUN_DIR");
const people = ready ? (JSON.parse(fs.readFileSync(file, "utf8")) as Person[]) : [];

async function as(browser: Browser, key: string) {
  const person = people.find((p) => p.key === key)!;
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(15_000);
  const errors = watchErrors(page);
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(person.email);
  await page.getByLabel("Password").fill(person.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  const open = (to: string) => page.goto(`/app/${person.business}${to}`);
  return { page, open, errors };
}
const needed = (page: Page) => page.getByText("Two-step sign-in needed").first();

test("a demo opens without two-step sign-in, a real business asks", async ({ browser }) => {
  const demo = await as(browser, "owner");
  for (const [to, title] of [
    ["/staff/pay", "Pay & payroll"],
    ["/staff/hr-setup", "HR set-up"],
    ["/finance", "Finance overview"],
  ]) {
    await demo.open(to);
    await expect(demo.page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(demo.page.getByText(/Demo with made-up people|Shared demo/)).toBeVisible();
    await expect(needed(demo.page)).toHaveCount(0);
  }
  await demo.page.goto("/account/security");
  await expect(demo.page.getByText("Demos don't need two-step sign-in")).toBeVisible();
  await expect(demo.page.getByRole("button", { name: /authenticator/ })).toHaveCount(0);

  const real = await as(browser, "other-business-owner");
  await real.open("/finance");
  await expect(needed(real.page)).toBeVisible();
  await expect(real.page.getByText(/made-up people/)).toHaveCount(0);
  await real.page.goto("/account/security");
  await expect(
    real.page.getByRole("button", { name: "Set up an authenticator app" }),
  ).toBeVisible();
  expect([...demo.errors, ...real.errors]).toEqual([]);
});

test("switching off the second person for pay: nobody else can confirm, so the owner says so", async ({
  browser,
}) => {
  // Only the owner may approve in the example business. Two people: supabase/tests/pay_second_off_test.sql.
  const { page, open, errors } = await as(browser, "owner");
  await open("/staff/hr-setup");
  const turnOn = page.getByRole("checkbox", { name: /Pay changes need a second person/ });
  if (await turnOn.count()) {
    await turnOn.check({ force: true });
    await page.locator("form", { has: turnOn }).getByRole("button", { name: "Save" }).click();
  }
  const box = page.getByRole("region", { name: "Pay changes need a second person: on" });
  await expect(box.getByText(/Nobody else can confirm/)).toBeVisible();
  await box.getByRole("checkbox", { name: /I switch it off myself/ }).check({ force: true });
  await box.getByRole("button", { name: "Switch it off" }).click();
  await expect(box).toHaveCount(0);
  await expect(turnOn).not.toBeChecked();
  expect(errors).toEqual([]);
});

test("the payroll file has the people on a salary who recorded no hours", async ({ browser }) => {
  const { page, open, errors } = await as(browser, "owner");
  await open("/staff/pay");
  await page.getByRole("link", { name: "Payroll export" }).first().click();
  await expect(page.getByText("Amelia Roberts").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("an offer above the approved pay waits for somebody else", async ({ browser }) => {
  const asker = await as(browser, "general-manager");
  await asker.open("/staff/hiring");
  await asker.page.getByRole("link", { name: "Waiter, Restaurant" }).click();
  await asker.page
    .getByRole("link", { name: /Nia Forrest/ })
    .first()
    .click();
  await expect(asker.page.getByText("Pay approved for this job")).toBeVisible();
  await asker.page.getByText("Change the offer").first().click();
  await asker.page.getByLabel("Pay", { exact: true }).fill("15.50");
  await asker.page.getByRole("button", { name: "Change the offer" }).click();
  await expect(asker.page.getByText(/Don't tell them yet/)).toBeVisible();
  await expect(asker.page.getByText(/can approve it/)).toBeVisible();

  const other = await as(browser, "owner");
  await other.open("/staff/hiring/vacancies");
  const offer = other.page.getByRole("region", { name: "An offer waits for your answer" });
  await expect(offer.getByText("£15.50 an hour")).toBeVisible();
  await offer.getByRole("button", { name: "Approve this pay" }).click();
  await expect(offer).toHaveCount(0);
  await asker.page.reload();
  await expect(asker.page.getByText(/Don't tell them yet/)).toHaveCount(0);
  await expect(asker.page.getByText("Pay of the offer approved").first()).toBeVisible();
  expect([...asker.errors, ...other.errors]).toEqual([]);
});

test("Changes in the HR plan wait for the business's own data protection check", async ({
  browser,
}) => {
  const { page, open, errors } = await as(browser, "hr");
  const flip = async (on: boolean) => {
    await open("/staff/hr-setup");
    const box = page.getByRole("checkbox", { name: /Changes in the HR plan/ });
    await box.setChecked(on, { force: true });
    await page.locator("form", { has: box }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved").first()).toBeVisible();
    await open("/staff/hr-plan/changes");
  };
  await flip(false);
  await expect(page.getByText("New plans can't be started")).toBeVisible();
  await flip(true);
  await expect(page.getByText("New plans can't be started")).toHaveCount(0);
  expect(errors).toEqual([]);
});
