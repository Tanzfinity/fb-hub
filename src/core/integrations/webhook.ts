// Webhook intake: the logic behind POST /api/integrations/webhooks/[provider]/[connectionId].
// Returns 404 while integrations (or this provider) are switched off in the app flags or in
// the database (the database switch is the real one: see docs/ACTIVATION.md), refuses oversized or
// malformed deliveries, and hands the raw body to the database, which checks the signature
// with the connection's Vault secret and stores each delivery once. Processing happens later
// (processWebhookDelivery), so the sender gets a quick answer.
import { reportIntegration } from "./errors";
import { isProviderEnabled, type IntegrationFlags } from "./flags";
import { validateConfig, type ProviderRegistry } from "./registry";
import { dedupeRecords } from "./external-refs";
import type { IntegrationStore } from "./store";
import { DELIVERY_ID, EVENT_TYPE, WEBHOOK_HEADERS, WEBHOOK_MAX_BYTES } from "./signature";
import type { ExternalRecord, WebhookDelivery } from "./types";

/**
 * The database's answers (20261209400300). "rejected" covers an unknown, wrong-provider or
 * inactive connection and a bad signature alike, so a caller cannot tell which; the reason is
 * in the database log only.
 */
export type IntakeOutcome =
  "stored" | "duplicate" | "disabled" | "rejected" | "stale" | "bad_request";

export type IntakeCall = (args: {
  provider: string;
  connectionId: string;
  deliveryId: string;
  timestamp: number;
  signature: string;
  eventType: string | null;
  body: string;
}) => Promise<IntakeOutcome | null>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS: Record<IntakeOutcome, number> = {
  stored: 202,
  duplicate: 200,
  disabled: 404,
  rejected: 401,
  stale: 401,
  bad_request: 400,
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
const notFound = () => new Response(null, { status: 404 });

/** Reads at most `limit` bytes of the body; null when it is larger. */
async function readBody(req: Request, limit: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}

export async function handleWebhookRequest(
  req: Request,
  params: { provider: string; connectionId: string },
  deps: {
    flags: IntegrationFlags;
    registry: ProviderRegistry;
    intake: IntakeCall;
    log?: (line: string) => void;
  },
): Promise<Response> {
  const provider = deps.registry.get(params.provider);
  if (
    !provider ||
    !provider.capabilities.webhooks ||
    !isProviderEnabled(provider, deps.flags) ||
    !UUID.test(params.connectionId)
  ) {
    return notFound();
  }
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const type = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) return json(415, { error: "content_type" });

  const deliveryId = req.headers.get(WEBHOOK_HEADERS.delivery) ?? "";
  const timestampText = req.headers.get(WEBHOOK_HEADERS.timestamp) ?? "";
  const signature = req.headers.get(WEBHOOK_HEADERS.signature) ?? "";
  const eventType = req.headers.get(WEBHOOK_HEADERS.event);
  if (
    !DELIVERY_ID.test(deliveryId) ||
    !/^\d{1,12}$/.test(timestampText) ||
    !/^sha256=[0-9a-f]{64}$/i.test(signature) ||
    (eventType !== null && !EVENT_TYPE.test(eventType))
  ) {
    return json(400, { error: "headers" });
  }
  const body = await readBody(req, WEBHOOK_MAX_BYTES);
  if (body === null) return json(413, { error: "too_large" });

  let outcome: IntakeOutcome | null;
  try {
    outcome = await deps.intake({
      provider: provider.key,
      connectionId: params.connectionId,
      deliveryId,
      timestamp: Number(timestampText),
      signature,
      eventType,
      body,
    });
  } catch {
    outcome = null;
  }
  if (!outcome) {
    reportIntegration(
      { event: "webhook_failed", provider: provider.key, connectionId: params.connectionId },
      deps.log,
    );
    return json(503, { error: "unavailable" });
  }
  reportIntegration(
    { event: "webhook", provider: provider.key, connectionId: params.connectionId, code: outcome },
    deps.log,
  );
  if (outcome === "disabled") return notFound();
  return json(STATUS[outcome], { result: outcome });
}

/**
 * Turns a stored delivery into records with the provider's handler and marks it processed
 * (which drops its payload). Records go back to the caller; writing them belongs to the
 * module that owns them.
 */
export async function processWebhookDelivery(
  eventId: string,
  delivery: WebhookDelivery & { provider: string; config: unknown },
  deps: { registry: ProviderRegistry; store: IntegrationStore; log?: (line: string) => void },
): Promise<{ ok: true; records: ExternalRecord[] } | { ok: false; error: string }> {
  const provider = deps.registry.get(delivery.provider);
  let error: string | null = null;
  let records: ExternalRecord[] = [];
  if (!provider?.handleWebhook) {
    error = "no handler";
  } else {
    const parsed = validateConfig(provider, delivery.config);
    if (!parsed.ok) {
      error = "settings not valid";
    } else {
      try {
        records = dedupeRecords(provider.handleWebhook(delivery, parsed.config)).records;
      } catch {
        error = "payload not understood";
      }
    }
  }
  await deps.store.finishWebhook(eventId, error);
  reportIntegration(
    {
      event: error ? "webhook_failed" : "webhook",
      provider: delivery.provider,
      code: error ? "unprocessed" : "processed",
    },
    deps.log,
  );
  return error ? { ok: false, error } : { ok: true, records };
}
