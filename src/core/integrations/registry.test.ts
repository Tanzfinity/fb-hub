import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { integrationRegistry } from "./index";
import { isProviderEnabled, readIntegrationFlags } from "./flags";
import {
  checkConnectionSettings,
  configHasSecrets,
  createRegistry,
  validateConfig,
} from "./registry";
import { INTEGRATION_KINDS, type AnyProvider } from "./types";

const read = (file: string) =>
  readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url), "utf8");
const migration = read("20261209400100_integrations_tables.sql");
const hrMigration = read("20270117080100_hr_partner_kinds.sql");

const provider = (over: Partial<AnyProvider> = {}): AnyProvider => ({
  key: "test_one",
  kind: "epos",
  isMock: true,
  capabilities: { pull: false, webhooks: false, push: false, fileExport: false },
  requiresCredential: false,
  configSchema: z.object({}),
  ...over,
});

describe("integration registry", () => {
  it("matches the provider catalogue seeded in the database, kind and webhooks included", () => {
    const seeded = [
      ...migration.matchAll(/\('([a-z_]+)', '([a-z_]+)', (true|false), (true|false), false\)/g),
    ].map((m) => ({ key: m[1], kind: m[2], isMock: m[3] === "true", webhooks: m[4] === "true" }));
    for (const m of hrMigration.matchAll(
      /\('(mock_[a-z_]+)', '([a-z_]+)', true, false, true, false\)/g,
    ))
      seeded.push({ key: m[1], kind: m[2], isMock: true, webhooks: false });
    expect(seeded.length).toBeGreaterThan(0);
    const code = integrationRegistry.list().map((p) => ({
      key: p.key,
      kind: p.kind,
      isMock: p.isMock,
      webhooks: p.capabilities.webhooks,
    }));
    expect(code).toEqual(seeded);
  });

  it("covers each kind the brief asks for with a mock, and RezLynx as the one real provider", () => {
    const mocks = integrationRegistry
      .list()
      .filter((p) => p.isMock)
      .map((p) => p.kind);
    for (const kind of [
      "pms",
      "epos",
      "reservations",
      "spa_booking",
      "accounting",
      "payroll",
      "pension",
      "job_board",
      "applicant_system",
      "health_scheme",
    ] as const) {
      expect(mocks).toContain(kind);
    }
    expect(
      integrationRegistry
        .list()
        .filter((p) => !p.isMock)
        .map((p) => p.key),
    ).toEqual(["rezlynx"]);
    expect(integrationRegistry.byKind("pms").map((p) => p.key)).toEqual(["rezlynx", "mock_pms"]);
    expect(INTEGRATION_KINDS).toHaveLength(12);
  });

  it("refuses bad keys, duplicates and capabilities without a handler", () => {
    expect(() => createRegistry([provider({ key: "Bad-Key" })])).toThrow(/Invalid/);
    expect(() => createRegistry([provider(), provider()])).toThrow(/twice/);
    expect(() =>
      createRegistry([
        provider({ capabilities: { pull: true, webhooks: false, push: false, fileExport: false } }),
      ]),
    ).toThrow(/no sync/);
    expect(() =>
      createRegistry([
        provider({ capabilities: { pull: false, webhooks: true, push: false, fileExport: false } }),
      ]),
    ).toThrow(/no handler/);
    expect(() =>
      createRegistry([
        provider({ capabilities: { pull: false, webhooks: false, push: true, fileExport: false } }),
      ]),
    ).toThrow(/no send/);
  });

  it("validates settings with the provider's schema", () => {
    const p = provider({ configSchema: z.object({ code: z.string().min(1) }) });
    expect(validateConfig(p, { code: "A1" })).toEqual({ ok: true, config: { code: "A1" } });
    expect(validateConfig(p, { code: "" })).toEqual({ ok: false });
    expect(validateConfig(p, null)).toEqual({ ok: false });
  });

  it("spots secret-looking keys at any depth, as the database does", () => {
    expect(configHasSecrets({ property: "A1", nested: [{ ok: 1 }] })).toBe(false);
    expect(configHasSecrets({ apiKey: "x" })).toBe(true);
    expect(configHasSecrets({ auth: { Password: "x" } })).toBe(true);
    expect(configHasSecrets({ list: [{ access_token: "x" }] })).toBe(true);
    // review M5: short and suffixed key names, auth headers and URLs with user information
    for (const bad of [
      { pwd: "x" },
      { key: "x" },
      { Key: "x" },
      { signing_key: "x" },
      { clientKey: "x" },
      { auth_header: "x" },
      { nested: { authHeader: "x" } },
      { header: "Bearer abc" },
      { header: "basic dXNlcjpwYXNz" },
      { url: "https://user:pass@example.test/feed" },
      { urls: ["sftp://user@files.example.test/"] },
    ]) {
      expect(configHasSecrets(bad), JSON.stringify(bad)).toBe(true);
    }
    for (const ok of [
      { monkey: 1 },
      { keyboard_layout: "uk" },
      { url: "https://example.test/feed?at=@home" },
      { note: "Basically fine" },
    ]) {
      expect(configHasSecrets(ok), JSON.stringify(ok)).toBe(false);
    }
  });

  it("spots the bypasses found in re-review N2, with separators and case normalised", () => {
    const keys = [
      "x-api-key",
      "X-API-KEY",
      "X_Api_Key",
      "accesskey",
      "ACCESSKEY",
      "access-key",
      "AccessKey",
      "pass",
      "PASS",
      "passphrase",
      "Pass-Phrase",
      "authorization",
      "Authorization",
      "auth",
      "X-Auth",
      "cookie",
      "Set-Cookie",
      "session",
      "Session",
      "sessionId",
      "jwt",
      "JWT",
      "to​ken",
      "bearer",
    ];
    for (const k of keys) expect(configHasSecrets({ [k]: "s" }), k).toBe(true);
    const values = [
      "Token abc123",
      "token abc123",
      "Digest username=x",
      "Negotiate YIIB",
      "AWS4-HMAC-SHA256 Credential=x",
      "Bearer abc",
      "Basic dXNlcjpwYXNz",
      " Bearer abc",
      "Bearer​abc",
      "//user:pass@pms.example.test/feed",
      "//user@pms.example.test",
      "user:pass@pms.example.test",
      "HTTPS://u:p@h.example.test",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
    ];
    for (const v of values) expect(configHasSecrets({ header: v }), JSON.stringify(v)).toBe(true);
    for (const ok of [
      { passenger_count: 2 },
      { monkey: "x" },
      { keys_total: 3 },
      { keyboard: "uk" },
      { contact: "ops@hotel.example.test" },
      { url: "https://pms.example.test/a@b" },
      { note: "Basically fine" },
    ]) {
      expect(configHasSecrets(ok), JSON.stringify(ok)).toBe(false);
    }
    // "<auth scheme> <word>" is refused even when it is prose: the rule errs on refusing
    expect(configHasSecrets({ label: "Basic plan" })).toBe(true);
  });

  it("checks settings before they are saved: provider, secrets on the raw input, then schema", () => {
    const registry = createRegistry([
      provider({ key: "strict_one", configSchema: z.object({ property_code: z.string() }) }),
    ]);
    expect(checkConnectionSettings(registry, "nope", {})).toEqual({
      ok: false,
      reason: "unknownProvider",
    });
    // the schema would strip the unknown key, so the raw input must be checked first
    expect(
      checkConnectionSettings(registry, "strict_one", { property_code: "A1", "x-api-key": "s" }),
    ).toEqual({ ok: false, reason: "secretInSettings" });
    expect(checkConnectionSettings(registry, "strict_one", { property_code: 7 })).toEqual({
      ok: false,
      reason: "notValid",
    });
    expect(checkConnectionSettings(registry, "strict_one", { property_code: "A1" })).toEqual({
      ok: true,
      config: { property_code: "A1" },
    });
  });
});

describe("integration flags", () => {
  const mock = { key: "mock_pms", isMock: true };
  const real = { key: "rezlynx", isMock: false };

  it("keeps everything off by default", () => {
    const flags = readIntegrationFlags({});
    expect(flags.enabled).toBe(false);
    expect(isProviderEnabled(mock, flags)).toBe(false);
    expect(isProviderEnabled(real, flags)).toBe(false);
  });

  it("needs the framework on and the provider listed", () => {
    expect(
      isProviderEnabled(real, readIntegrationFlags({ INTEGRATIONS_PROVIDERS: "rezlynx" })),
    ).toBe(false);
    expect(isProviderEnabled(real, readIntegrationFlags({ INTEGRATIONS_ENABLED: "true" }))).toBe(
      false,
    );
    expect(
      isProviderEnabled(
        real,
        readIntegrationFlags({
          INTEGRATIONS_ENABLED: "true",
          INTEGRATIONS_PROVIDERS: " rezlynx , x",
        }),
      ),
    ).toBe(true);
    expect(
      isProviderEnabled(
        real,
        readIntegrationFlags({ INTEGRATIONS_ENABLED: "1", INTEGRATIONS_PROVIDERS: "rezlynx" }),
      ),
    ).toBe(false);
  });

  it("keeps mocks out of production builds unless explicitly allowed", () => {
    const base = { INTEGRATIONS_ENABLED: "true", INTEGRATIONS_PROVIDERS: "mock_pms" };
    expect(
      isProviderEnabled(mock, readIntegrationFlags({ ...base, NODE_ENV: "development" })),
    ).toBe(true);
    expect(isProviderEnabled(mock, readIntegrationFlags({ ...base, NODE_ENV: "production" }))).toBe(
      false,
    );
    expect(
      isProviderEnabled(
        mock,
        readIntegrationFlags({ ...base, NODE_ENV: "production", INTEGRATIONS_ALLOW_MOCKS: "true" }),
      ),
    ).toBe(true);
  });
});
