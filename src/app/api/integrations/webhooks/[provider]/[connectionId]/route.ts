import { integrationRegistry } from "@/core/integrations";
import { readIntegrationFlags } from "@/core/integrations/flags";
import { handleWebhookRequest, type IntakeOutcome } from "@/core/integrations/webhook";
import { createClient } from "@/lib/supabase/server";

const OUTCOMES = new Set<IntakeOutcome>([
  "stored",
  "duplicate",
  "disabled",
  "rejected",
  "stale",
  "bad_request",
]);

/**
 * Webhook intake for integrations. 404 while integrations or the provider are switched off.
 * The real switch is in the database (private.app_settings 'integrations_enabled' and
 * private.integration_providers.enabled); INTEGRATIONS_ENABLED / INTEGRATIONS_PROVIDERS are a
 * second layer in front of it. The
 * signature is checked in the database with the connection's Vault secret; nothing is
 * processed here. See src/core/integrations/signature.ts for the scheme.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string; connectionId: string }> },
) {
  const { provider, connectionId } = await params;
  return handleWebhookRequest(
    request,
    { provider, connectionId },
    {
      flags: readIntegrationFlags(),
      registry: integrationRegistry,
      intake: async (a) => {
        // The sender has no session: this runs as anon, which may call only the intake.
        const supabase = await createClient();
        const { data, error } = await supabase.rpc("integration_webhook_intake", {
          p_provider: a.provider,
          p_connection: a.connectionId,
          p_delivery_id: a.deliveryId,
          p_timestamp: a.timestamp,
          p_signature: a.signature,
          p_event_type: a.eventType,
          p_body: a.body,
        });
        if (error || !OUTCOMES.has(data as IntakeOutcome)) return null;
        return data as IntakeOutcome;
      },
    },
  );
}

/** Only POST is accepted; other methods look the same as a switched-off intake. */
const notFound = () => new Response(null, { status: 404 });
export { notFound as GET, notFound as PUT, notFound as PATCH, notFound as DELETE };
