import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { integrationRegistry } from "./index";
import { isProviderEnabled, readIntegrationFlags } from "./flags";
import { configHasSecrets, createRegistry, validateConfig } from "./registry";
import { INTEGRATION_KINDS, type AnyProvider } from "./types";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261209400100_integrations_tables.sql", import.meta.url),
  "utf8",
);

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
    expect(INTEGRATION_KINDS).toHaveLength(8);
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
