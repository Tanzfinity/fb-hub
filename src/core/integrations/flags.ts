// The configuration gate for integrations. Everything is off unless the deployment says
// otherwise; the database has its own switch per provider (private.integration_providers).
//
//   INTEGRATIONS_ENABLED=true            the framework (webhook intake, syncs) is on
//   INTEGRATIONS_PROVIDERS=key1,key2     the providers allowed on this deployment
//   INTEGRATIONS_ALLOW_MOCKS=true        mock providers allowed in production builds
//
// Mock providers are allowed outside production builds without the last flag, but still only
// when listed in INTEGRATIONS_PROVIDERS. See docs/ACTIVATION.md.
import type { AnyProvider } from "./types.ts";

type Env = Record<string, string | undefined>;

export type IntegrationFlags = {
  enabled: boolean;
  providers: ReadonlySet<string>;
  allowMocks: boolean;
};

export function readIntegrationFlags(env: Env = process.env): IntegrationFlags {
  const providers = new Set(
    (env.INTEGRATIONS_PROVIDERS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[a-z][a-z0-9_]{1,40}$/.test(s)),
  );
  return {
    enabled: env.INTEGRATIONS_ENABLED === "true",
    providers,
    allowMocks: env.NODE_ENV !== "production" || env.INTEGRATIONS_ALLOW_MOCKS === "true",
  };
}

/** True only when the framework is on, the provider is listed, and a mock is allowed here. */
export function isProviderEnabled(
  provider: Pick<AnyProvider, "key" | "isMock">,
  flags: IntegrationFlags,
): boolean {
  if (!flags.enabled || !flags.providers.has(provider.key)) return false;
  return !provider.isMock || flags.allowMocks;
}
