import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";
import type { ProviderInfo } from "./labels";

export type IntegrationConnection = Pick<
  Tables<"integration_connections">,
  "id" | "location_id" | "provider" | "status" | "config" | "last_synced_at" | "last_error_code"
> & { hasCredential: boolean; hasSigningSecret: boolean };

export type IntegrationOverview = {
  providers: ProviderInfo[];
  connections: IntegrationConnection[];
};

/**
 * Settings → Integrations → Connections: the provider list with its switches, and the
 * connections this person may manage (RLS: integrations.manage and the property reachable),
 * with whether a credential is stored. Three reads, run together. Throws on a failed read, so
 * a failure is never shown as "nothing set up". A business has at most one connection per
 * provider and property, so far under the 1,000-row limit.
 */
export async function getIntegrationOverview(orgId: string): Promise<IntegrationOverview> {
  const supabase = await createClient();
  const [providers, connections, secrets] = await Promise.all([
    supabase.rpc("integration_overview", { p_org: orgId }),
    supabase
      .from("integration_connections")
      .select("id, location_id, provider, status, config, last_synced_at, last_error_code")
      .eq("organisation_id", orgId)
      .order("created_at")
      .order("id"),
    supabase.rpc("integration_connection_secrets", { p_org: orgId }),
  ]);
  if (providers.error || connections.error || secrets.error) {
    throw new Error("Could not load the integration connections.");
  }
  const flags = new Map((secrets.data ?? []).map((s) => [s.connection_id, s]));
  return {
    providers: (providers.data ?? []).map((p) => ({
      provider: p.provider,
      kind: p.kind,
      isMock: p.is_mock,
      supportsWebhooks: p.supports_webhooks,
      providerEnabled: p.provider_enabled,
      platformOn: p.platform_on,
      mocksAllowed: p.mocks_allowed,
    })),
    connections: (connections.data ?? []).map((c) => ({
      ...c,
      hasCredential: flags.get(c.id)?.has_credential ?? false,
      hasSigningSecret: flags.get(c.id)?.has_signing_secret ?? false,
    })),
  };
}
