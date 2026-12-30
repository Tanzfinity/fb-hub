import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { grantAllModules } from "./grant-modules";

/** The shared start of the short area specs: the owner test account and a new business of its own. */
export const owner = {
  email: process.env.E2E_OWNER_EMAIL ?? "",
  password: process.env.E2E_OWNER_PASSWORD ?? "",
};

/** Signs the owner in, makes a new business with one property, "Main site", and grants `modules` (all when left out). */
export async function newBusiness(page: Page, name: string, modules?: string[]) {
  const slug = `e2e-${Date.now().toString(36)}`;
  page.setDefaultTimeout(30_000); // a missing field says so in half a minute, not at the test's limit
  await page.goto("/sign-in?next=/onboarding");
  await page.getByLabel("Email address").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/onboarding");
  // Typed again if the page was still starting up and lost it.
  const title = page.getByLabel("Business or group name");
  await expect(async () => {
    await title.fill(name);
    await page.waitForTimeout(300);
    await expect(title).toHaveValue(name, { timeout: 500 });
  }).toPass();
  await page.getByLabel("Workspace web address").fill(slug);
  await page.getByText("Restaurant", { exact: true }).click();
  await page.getByLabel(/First property name/).fill("Main site");
  await page.getByLabel(/I agree to the terms of service/).check();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(`**/app/${slug}`);
  await grantAllModules(page, slug, modules);
  return `/app/${slug}`;
}

/** Browser errors as they happen; expect the result to be empty at the end. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

/** RFC 6238 code (SHA-1, 6 digits, 30 s), as authenticator apps compute it. */
export function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

/**
 * Sets up two-step sign-in from the Finance page that asks for it, and comes back to that page.
 * Finish with `removeTwoStep`, also after a failure, so the shared test account keeps working.
 */
export async function setUpTwoStep(page: Page, financePath: string) {
  await page.goto(financePath);
  await page.getByRole("link", { name: "Set up two-step sign-in" }).first().click();
  await page.waitForURL("**/account/security**");
  await page.getByLabel("Your password").fill(owner.password);
  await page.getByRole("button", { name: "Set up an authenticator app" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())?.trim() ?? "";
  expect(secret.length).toBeGreaterThan(15);
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Turn on" }).click();
  await page.waitForURL((url) => url.pathname === financePath);
}

export async function removeTwoStep(page: Page) {
  await page.goto("/account/security");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Off.")).toBeVisible();
}
