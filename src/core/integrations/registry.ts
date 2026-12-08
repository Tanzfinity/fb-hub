// The provider registry: every provider the code knows about, looked up by key. The keys must
// match private.integration_providers (seeded by 20261209400100); registry.test.ts checks it.
import type { AnyProvider, IntegrationKind } from "./types";

export type ProviderRegistry = {
  get(key: string): AnyProvider | undefined;
  list(): readonly AnyProvider[];
  byKind(kind: IntegrationKind): readonly AnyProvider[];
};

export function createRegistry(providers: readonly AnyProvider[]): ProviderRegistry {
  const byKey = new Map<string, AnyProvider>();
  for (const p of providers) {
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(p.key)) throw new Error(`Invalid provider key: ${p.key}`);
    if (byKey.has(p.key)) throw new Error(`Provider registered twice: ${p.key}`);
    if (p.capabilities.pull && !p.sync)
      throw new Error(`Provider ${p.key} can pull but has no sync`);
    if (p.capabilities.webhooks && !p.handleWebhook)
      throw new Error(`Provider ${p.key} takes webhooks but has no handler`);
    byKey.set(p.key, p);
  }
  const all = [...byKey.values()];
  return {
    get: (key) => byKey.get(key),
    list: () => all,
    byKind: (kind) => all.filter((p) => p.kind === kind),
  };
}

/** Validates non-secret settings with the provider's schema. */
export function validateConfig<C>(
  provider: {
    configSchema: { safeParse(v: unknown): { success: true; data: C } | { success: false } };
  },
  config: unknown,
): { ok: true; config: C } | { ok: false } {
  const r = provider.configSchema.safeParse(config ?? {});
  return r.success ? { ok: true, config: r.data } : { ok: false };
}

/**
 * Same rule as private.integration_config_ok (20261209400500): no key anywhere that looks like
 * a secret, and no string value that looks like one (a Bearer/Basic header or a URL with user
 * information). Defence in depth: secrets belong in Vault.
 */
const SECRET_KEY =
  /(secret|password|passwd|pwd|token|api_?key|private_?key|credential|signature|auth_?header)/i;
const SECRET_KEY_SUFFIX = /(_[Kk][Ee][Yy]|Key)$/;
const SECRET_VALUE = /^\s*(bearer|basic)\s|^[a-z][a-z0-9+.-]*:\/\/[^/?#\s]*@/i;

function secretKey(k: string): boolean {
  return SECRET_KEY.test(k) || k.toLowerCase() === "key" || SECRET_KEY_SUFFIX.test(k);
}

export function configHasSecrets(value: unknown): boolean {
  if (typeof value === "string") return SECRET_VALUE.test(value);
  if (Array.isArray(value)) return value.some(configHasSecrets);
  if (value && typeof value === "object") {
    return Object.entries(value).some(([k, v]) => secretKey(k) || configHasSecrets(v));
  }
  return false;
}
