// The provider registry: every provider the code knows about, looked up by key. The keys must
// match private.integration_providers (seeded by 20261209400100); registry.test.ts checks it.
import type { AnyProvider, IntegrationKind } from "./types.ts";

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
    if (p.capabilities.push && !p.send)
      throw new Error(`Provider ${p.key} can push but has no send`);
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
 * Same rule as private.integration_config_ok (20261209400600): no key anywhere that looks like
 * a secret, and no string value that looks like one. A heuristic and defence in depth only:
 * secrets belong in Vault (integration_set_credential).
 *
 * Keys are checked twice: squashed (lower case, every character but a–z and 0–9 removed, so
 * "X-API-KEY", "access-key" and a zero-width-joined "to​ken" are caught) against
 * SECRET_KEY_PARTS, and split into words (camelCase and any separator) against
 * SECRET_KEY_WORDS, so "pass", "auth" or "clientKey" are caught but "passenger" and "monkey"
 * are not. Values: an HTTP auth scheme followed by whitespace (non-breaking and zero-width
 * spaces included) and a credential, user information in a URL with or without a scheme
 * ("https://u:p@h", "//u:p@h", "u:p@h"), or a JWT.
 */
const SECRET_KEY_PARTS =
  /(secret|password|passwd|passphrase|pwd|token|apikey|privatekey|accesskey|credential|signature|authheader|authorization|cookie|jwt|bearer)/;
const SECRET_KEY_WORDS = new Set(["key", "pass", "auth", "session"]);
const SP = "[\\s\\u200b-\\u200d\\u2060]";
const SECRET_VALUES = [
  new RegExp(
    `^${SP}*(bearer|basic|token|digest|negotiate|ntlm|hoba|mutual|oauth|vapid|scram-sha-1|scram-sha-256|aws4-hmac-sha256)${SP}+[^\\s\\u200b-\\u200d\\u2060]`,
    "i",
  ),
  new RegExp(`^${SP}*([a-z][a-z0-9+.-]*:)?//[^/?#\\s]*@`, "i"),
  new RegExp(`^${SP}*[^\\s/?#@:]+:[^\\s/?#@]*@[^\\s/?#@]`),
  new RegExp(`^${SP}*eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.`),
];

function secretKey(k: string): boolean {
  const squashed = k.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (SECRET_KEY_PARTS.test(squashed)) return true;
  const words = k
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  return words.some((w) => SECRET_KEY_WORDS.has(w));
}

/** True when a string looks like a credential (see above). */
export function secretValue(v: string): boolean {
  return SECRET_VALUES.some((re) => re.test(v));
}

export function configHasSecrets(value: unknown): boolean {
  if (typeof value === "string") return secretValue(value);
  if (Array.isArray(value)) return value.some(configHasSecrets);
  if (value && typeof value === "object") {
    return Object.entries(value).some(([k, v]) => secretKey(k) || configHasSecrets(v));
  }
  return false;
}

export type SettingsCheck =
  | { ok: true; config: Record<string, unknown> }
  | { ok: false; reason: "unknownProvider" | "secretInSettings" | "notValid" };

/**
 * The app's check before a connection's settings are saved: a known provider, nothing that
 * looks like a secret (checked on the raw input, before the provider's schema could strip an
 * unknown key), and the provider's own schema. The database checks again
 * (private.integration_config_ok).
 */
export function checkConnectionSettings(
  registry: ProviderRegistry,
  providerKey: string,
  config: unknown,
): SettingsCheck {
  const provider = registry.get(providerKey);
  if (!provider) return { ok: false, reason: "unknownProvider" };
  if (configHasSecrets(config)) return { ok: false, reason: "secretInSettings" };
  const parsed = validateConfig(provider, config);
  if (!parsed.ok) return { ok: false, reason: "notValid" };
  if (configHasSecrets(parsed.config)) return { ok: false, reason: "secretInSettings" };
  if (!parsed.config || typeof parsed.config !== "object" || Array.isArray(parsed.config)) {
    return { ok: false, reason: "notValid" };
  }
  return { ok: true, config: parsed.config as Record<string, unknown> };
}
