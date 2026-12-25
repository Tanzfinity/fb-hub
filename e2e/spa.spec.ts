import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Spa & Wellness v0 (16/12/2026). The owner creates a hotel workspace, adds a treatment room, a
 * treatment and a consent form, ticks themselves as the therapist, books a treatment for
 * tomorrow, sees a second booking in the same room refused as a clash, records the guest's
 * consent and sees that consultations stay off until the business signs off its DPIA.
 * Permissions, the protected consultation store, the import and the Action Centre items are
 * covered by supabase/tests/spa_test.sql and spa_consult_test.sql.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const shots = process.env.E2E_SCREENSHOT_DIR;

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

async function signIn(page: Page, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

/** Tomorrow in London as YYYY-MM-DD (the booking form's date field). */
function tomorrow(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function book(page: Page, base: string, date: string, guest: string) {
  await page.goto(`${base}/diary?date=${date}&book=1`);
  await page.getByLabel("Treatment", { exact: true }).selectOption({ index: 1 });
  const therapist = page.getByLabel("Therapist", { exact: true });
  await therapist.selectOption({ index: 1 });
  await page.getByLabel("Room", { exact: true }).selectOption({ label: "Willow Room" });
  await page.getByLabel("Date", { exact: true }).fill(date);
  await page.getByLabel("Start", { exact: true }).fill("10:00");
  await page.getByLabel("Lead guest's name").fill(guest);
  await page.getByRole("button", { name: "Book", exact: true }).click();
}

test("spa booking, clash, consent and the DPIA notice", async ({ page }) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const base = `/app/${slug}/spa`;
  const date = tomorrow();

  await test.step("create a hotel workspace with a spa set up", async () => {
    await signIn(page, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Spa");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Hotel", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);

    await page.goto(`${base}/setup?tab=rooms&new=room`);
    await page.getByLabel("Room name").first().fill("Willow Room");
    await page.getByRole("button", { name: "Add room" }).click();
    await expect(page.getByText("Willow Room").first()).toBeVisible();
    await page.goto(`${base}/setup?tab=consultations`);
    await page.locator("summary").filter({ hasText: "Consent form" }).click();
    await page.getByLabel("Title", { exact: true }).fill("Treatment consent");
    await page
      .getByLabel("Wording the guest agrees to")
      .fill("I agree to the treatment described to me.");
    await page.getByRole("button", { name: "Publish new version" }).first().click();
    await expect(page.getByText("Published as a new version.").last()).toBeVisible();

    await page.goto(`${base}/treatments?new=1`);
    await page.getByLabel("Name", { exact: true }).last().fill("Back massage");
    await page.getByLabel("Minutes", { exact: true }).last().fill("30");
    // The consultation section (and its DPIA notice) shows only for treatments that need one.
    await page.getByLabel("Needs a health consultation before treatment").last().check();
    await page.getByRole("button", { name: "Add treatment" }).click();
    await expect(page.getByText("Back massage").first()).toBeVisible();
    // Who does what: one closed row a person, and one Save for the page.
    await page.goto(`${base}/treatments?tab=who`);
    const main = page.getByRole("main");
    const person = main.locator("summary").filter({ hasText: "Olivia Owner" });
    if (!(await person.isVisible())) await main.locator("summary").first().click();
    await person.click();
    await main.getByRole("checkbox", { name: "Back massage" }).first().check();
    await main.getByRole("button", { name: /^Save/ }).click();
    await expect(main.getByText(/saved/i).filter({ visible: true }).first()).toBeVisible();
  });

  await test.step("book a treatment, then see a clash refused", async () => {
    await book(page, base, date, "E2E Guest");
    await expect(page.getByText(/^Booked/).last()).toBeVisible();
    await page.goto(`${base}/diary?date=${date}`);
    await expect(page.getByText("E2E Guest").first()).toBeVisible();
    await shot(page, "spa-diary");

    await book(page, base, date, "E2E Second Guest");
    await expect(page.getByText("That clashes with another booking.").last()).toBeVisible();
  });

  await test.step("record consent and see the DPIA notice", async () => {
    await page.goto(`${base}/diary?date=${date}`);
    await page
      .getByRole("link", { name: /E2E Guest/ })
      .first()
      .click();
    await page.waitForURL(`**${base}/appointments/*`);
    await expect(page.getByText("Consent not recorded yet.")).toBeVisible();
    await page.getByRole("button", { name: "Record consent" }).click();
    await expect(page.getByText("Consent recorded.").last()).toBeVisible();
    await expect(page.getByText(/^Consent given, recorded/)).toBeVisible();
    await expect(
      page.getByText(
        "Consultations are switched off. They stay off until your business has done and signed off its data protection impact assessment (DPIA).",
      ),
    ).toBeVisible();
    await shot(page, "spa-appointment");
  });
});
