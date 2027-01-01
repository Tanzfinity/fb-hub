import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { grantAllModules } from "./support/grant-modules";

/**
 * Phase 5c: food safety hardening. The owner creates a restaurant workspace,
 * logs a temperature and signs off cleaning while the device is offline (both
 * are kept on the device and sent when the connection returns), records a
 * delivery with a photo, and sets how long records are kept. Countersigning,
 * device-time limits, photo storage rules and deleting old records are covered
 * by supabase/tests/food_safety_5c_test.sql.
 */
const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};
const shots = process.env.E2E_SCREENSHOT_DIR;

test.skip(!owner.email, "Set E2E_OWNER_* to run the end-to-end tests.");

// A 2×2 PNG (valid image, so the browser can decode and compress it).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64",
);

async function signIn(page: Page, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

test("Phase 5c: offline records, photo evidence and record keeping", async ({ page, context }) => {
  test.setTimeout(240_000);
  const slug = `e2e-${Date.now().toString(36)}`;
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    // Requests the browser cannot make while offline are expected.
    if (m.type() === "error" && !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(m.text()))
      consoleErrors.push(m.text());
  });
  const base = `/app/${slug}/food-safety`;

  await test.step("create a restaurant workspace with a fridge and a cleaning task", async () => {
    await signIn(page, "/sign-in?next=/onboarding");
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Business or group name").fill("E2E Food Safety 5c");
    await page.getByLabel("Workspace web address").fill(slug);
    await page.getByText("Restaurant", { exact: true }).click();
    await page.getByLabel(/First property name/).fill("Main site");
    await page.getByLabel(/I agree to the terms of service/).check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(`**/app/${slug}`);
    await grantAllModules(page, slug);
    await page.goto(`/app/${slug}`);

    await page.goto(`${base}/equipment?new=1`);
    await page.getByLabel("Name").last().fill("Walk-in fridge");
    await page.getByRole("button", { name: "Add equipment" }).click();
    await expect(page.getByText("Equipment added.").last()).toBeVisible();

    await page.goto(`${base}/cleaning?tab=schedule&new=1`);
    await page.getByLabel("Task").fill("Wipe down prep benches");
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByText("Cleaning task added.").last()).toBeVisible();
    await page.goto(`${base}/cleaning`);
  });

  await test.step("sign off cleaning offline, then it is sent when back online", async () => {
    await context.setOffline(true);
    await expect(page.getByText("You're offline")).toBeVisible();
    await page.getByRole("button", { name: "Sign off Wipe down prep benches" }).click();
    await expect(page.getByText("Saved on this device.").first()).toBeVisible();
    await expect(page.getByText("1 record is waiting on this device.")).toBeVisible();
    await shot(page, "5c-cleaning-offline");

    await context.setOffline(false);
    await expect(page.getByText("1 record sent from this device.").last()).toBeVisible();
    await expect(page.getByText("Nothing left to sign off.")).toBeVisible();
    await expect(page.getByText("1 record is waiting on this device.")).toHaveCount(0);
  });

  await test.step("log a temperature offline; it keeps the time it was taken", async () => {
    await page.goto(base);
    await context.setOffline(true);
    const reading = page.getByLabel("Reading for Walk-in fridge (°C)");
    await reading.fill("3.5");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Saved on this device.").last()).toBeVisible();
    await expect(reading).toHaveValue("");
    await expect(page.getByText("1 record is waiting on this device.")).toBeVisible();
    await shot(page, "5c-temperature-offline");

    await context.setOffline(false);
    await expect(page.getByText("1 record sent from this device.").last()).toBeVisible();
    await expect(page.getByText(/^Last today: 3\.5°C/)).toBeVisible();
  });

  await test.step("an out-of-range reading can carry a photo", async () => {
    await page.getByLabel("Reading for Walk-in fridge (°C)").fill("9");
    await page.getByLabel("What did you do?").fill("Moved stock to the reach-in fridge");
    await page
      .locator("form")
      .filter({ has: page.getByLabel("What did you do?") })
      .locator('input[type="file"]')
      .setInputFiles({ name: "fridge.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByAltText("Photo you added")).toBeVisible();
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText(/corrective action has been opened/).last()).toBeVisible();
    await page.goto(`${base}?tab=recent`);
    await expect(page.getByRole("link", { name: "Photo" }).first()).toBeVisible();
  });

  await test.step("record a delivery with a photo", async () => {
    await page.goto(`${base}/deliveries?new=1`);
    await page.getByLabel("Supplier").fill("Fresh Foods Ltd");
    // A supplier not on the list yet needs a reason before the delivery is taken.
    await page
      .getByLabel("Why are you taking this delivery?")
      .fill("Usual supplier, not set up yet");
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: "note.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByAltText("Photo you added")).toBeVisible();
    await page.getByRole("button", { name: "Record delivery" }).click();
    await expect(page.getByText("Delivery recorded.").last()).toBeVisible();
    const photo = page.getByRole("link", { name: "Photo" }).first();
    await expect(photo).toBeVisible();
    // The link is a short-lived signed URL to the private bucket.
    await expect(photo).toHaveAttribute(
      "href",
      /\/storage\/v1\/object\/sign\/food-safety-photos\//,
    );
    // The form is ready for the next delivery without the old photo.
    await expect(page.getByAltText("Photo you added")).toHaveCount(0);
    await shot(page, "5c-delivery-photo");
  });

  await test.step("owner sets how long records are kept", async () => {
    await page.goto(`${base}/records`);
    await expect(page.getByRole("heading", { name: "Keeping records" })).toBeVisible();
    await page.getByLabel("Keep records for").selectOption("24");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Records will be kept for 24 months.").last()).toBeVisible();
    await expect(page.getByLabel("Keep records for")).toHaveValue("24");
    await expect(page.getByText(/^Nothing is older than \d{2}\/\d{2}\/\d{4}\.$/)).toBeVisible();
    await page.goto(`${base}?tab=recent`);
    await expect(page.getByRole("link", { name: "Photo" }).first()).toBeVisible();
    await shot(page, "5c-records-retention");
  });

  expect(consoleErrors).toEqual([]);
});
