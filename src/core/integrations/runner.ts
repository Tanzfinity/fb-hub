// Runs one queued sync: claim it once, check the provider is switched on and configured,
// call the provider (with short in-process retries), map records through external references,
// hand them to the sink, record the outcome and counts, and queue a later retry when the
// failure may pass. Sync history is the integration_sync_runs row this writes.
import { classifyError, IntegrationError, isRetryable, reportIntegration } from "./errors.ts";
import { sendBatch } from "./hr/send.ts";
import { dedupeRecords, resolveRef } from "./external-refs.ts";
import { isProviderEnabled, type IntegrationFlags } from "./flags.ts";
import { validateConfig, type ProviderRegistry } from "./registry.ts";
import { retryDelaySeconds, withRetry, type RetryOptions } from "./retry.ts";
import type { IntegrationStore } from "./store.ts";
import { noNetwork, type ExternalRecord, type SyncErrorCode, type Transport } from "./types.ts";

/**
 * Where mapped records go. Writing domain records (rooms, sales, bookings) belongs to the
 * module that owns them and comes with each real integration; until then the default sink
 * keeps nothing, so a sync records counts only.
 */
/** Runs in one failure chain (attempt 1 plus up to 4 retries; integration_retry_run). */
export const MAX_RUN_ATTEMPTS = 5;
/**
 * Provider calls inside one run. Fixed: neither a provider nor a caller can raise it, so a
 * failure chain makes at most MAX_RUN_ATTEMPTS × MAX_CALLS_PER_RUN provider calls.
 */
export const MAX_CALLS_PER_RUN = 1;

export type RecordSink = (
  record: ExternalRecord,
  ref: {
    entityId: string;
    isNew: boolean;
    organisationId: string;
    connectionId: string;
    runId: string;
  },
) => Promise<void>;
export const countOnlySink: RecordSink = async () => undefined;

export type RunDeps = {
  store: IntegrationStore;
  registry: ProviderRegistry;
  flags: IntegrationFlags;
  transport?: Transport;
  sink?: RecordSink;
  /** London calendar date, YYYY-MM-DD. */
  today: string;
  retry?: RetryOptions;
  random?: () => number;
  log?: (line: string) => void;
  newId?: () => string;
};

export type RunResult =
  | { status: "skipped" }
  | { status: "succeeded" | "partial"; created: number; updated: number; skipped: number }
  | { status: "failed"; code: SyncErrorCode; retryRunId: string | null };

export async function runClaimedSync(runId: string, deps: RunDeps): Promise<RunResult> {
  const claim = await deps.store.claimRun(runId);
  if (!claim) {
    reportIntegration({ event: "sync_skipped", provider: "unknown", runId }, deps.log);
    return { status: "skipped" };
  }
  const provider = deps.registry.get(claim.provider);
  let recordsIn = 0;
  try {
    if (!provider || !isProviderEnabled(provider, deps.flags)) {
      throw new IntegrationError("config", "provider not available");
    }
    const parsed = validateConfig(provider, claim.config);
    if (!parsed.ok) throw new IntegrationError("config", "settings not valid");
    if (provider.requiresCredential && !claim.credential) {
      throw new IntegrationError("config", "credential missing");
    }
    const ctx = {
      connectionId: claim.connectionId,
      organisationId: claim.organisationId,
      locationId: claim.locationId,
      config: parsed.config,
      credential: claim.credential,
      transport: deps.transport ?? noNetwork,
      today: deps.today,
    };
    // A run that belongs to a batch sends it and reads nothing else.
    const batch = await deps.store.hr.batch(runId);
    if (batch) {
      const sent = await sendBatch(runId, deps.store.hr, provider, batch, ctx);
      const outcome = { created: sent.received, updated: 0, skipped: sent.refused };
      await deps.store.finishRun(runId, {
        status: "succeeded",
        recordsIn: sent.answered,
        ...outcome,
      });
      reportIntegration(
        {
          event: "sync_finished",
          provider: claim.provider,
          runId,
          connectionId: claim.connectionId,
          code: "succeeded",
          counts: { received: sent.received, refused: sent.refused },
        },
        deps.log,
      );
      return { status: "succeeded", ...outcome };
    }
    if (!provider.sync) throw new IntegrationError("config", "provider not available");
    const sync = provider.sync.bind(provider);
    const result = await withRetry(
      () => sync(ctx),
      // One provider call per run, whatever a provider or caller asks for: the database
      // retries a failed run (integration_retry_run, one successor per run), so a failure
      // chain makes at most MAX_RUN_ATTEMPTS provider calls in all (review M10, N1).
      { ...deps.retry, maxAttempts: MAX_CALLS_PER_RUN },
    );
    recordsIn = result.records.length;
    const { records, skipped } = dedupeRecords(result.records);
    let created = 0;
    let updated = 0;
    const sink = deps.sink ?? countOnlySink;
    for (const record of records) {
      const ref = await resolveRef(deps.store, runId, record, deps.newId);
      await sink(record, {
        ...ref,
        organisationId: claim.organisationId,
        connectionId: claim.connectionId,
        runId,
      });
      if (ref.isNew) created++;
      else updated++;
    }
    const status = result.partial ? "partial" : "succeeded";
    await deps.store.finishRun(runId, { status, recordsIn, created, updated, skipped });
    reportIntegration(
      {
        event: "sync_finished",
        provider: claim.provider,
        runId,
        connectionId: claim.connectionId,
        code: status,
        counts: { in: recordsIn, created, updated, skipped },
      },
      deps.log,
    );
    return { status, created, updated, skipped };
  } catch (e) {
    const { code, detail } = classifyError(e);
    await deps.store.finishRun(runId, { status: "failed", recordsIn, code, detail });
    const retryRunId = isRetryable(code)
      ? await deps.store.retryRun(runId, retryDelaySeconds(claim.attempt, deps.random))
      : null;
    reportIntegration(
      {
        event: "sync_failed",
        provider: claim.provider,
        runId,
        connectionId: claim.connectionId,
        code,
      },
      deps.log,
    );
    return { status: "failed", code, retryRunId };
  }
}
