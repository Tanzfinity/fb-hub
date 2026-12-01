import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a running app (`pnpm build && pnpm start`).
 * They need two pre-confirmed test accounts in a DEVELOPMENT Supabase project:
 *   E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD   — owns the test organisation
 *   E2E_STAFF_EMAIL / E2E_STAFF_PASSWORD   — is invited during the test
 * Never point these tests at production.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "off",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } },
    },
  ],
});
