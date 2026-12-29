// Where sync runs, references and webhook deliveries are recorded. The real store calls the
// service-role-only integration_* functions (20261209400200): it is for a future worker
// (Edge Function or job runner), because the web app deliberately has no service-role
// client. The memory store backs tests and local development.
import { readBatch, type HrBatchStore } from "./hr/send.ts";
import type { SyncErrorCode } from "./types.ts";

export type ClaimedRun = {
  runId: string;
  connectionId: string;
  organisationId: string;
  locationId: string | null;
  provider: string;
  config: unknown;
  credential: string | null;
  attempt: number;
};

export type RunOutcome =
  | {
      status: "succeeded" | "partial";
      recordsIn: number;
      created: number;
      updated: number;
      skipped: number;
    }
  | { status: "failed"; recordsIn: number; code: SyncErrorCode; detail: string | null };

export interface IntegrationStore {
  /** Single-use claim: null when the run is not claimable (taken, overdue, connection off). */
  claimRun(runId: string): Promise<ClaimedRun | null>;
  finishRun(runId: string, outcome: RunOutcome): Promise<void>;
  /** Queues the next attempt after `delaySeconds`; null when the run is not retried. */
  retryRun(runId: string, delaySeconds: number): Promise<string | null>;
  /** Maps an external id to `candidate` unless already mapped; returns the mapped record id. */
  upsertRef(
    runId: string,
    ref: { externalType: string; externalId: string; entityType: string; candidate: string },
  ): Promise<string>;
  finishWebhook(eventId: string, error: string | null): Promise<void>;
  /** Batches for companies that HR works with (20270117080300, 080400). */
  hr: HrBatchStore;
}

/** The minimal client shape the real store needs (a Supabase client with the service role). */
export type RpcClient = {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
};

function check<T>(r: { data: unknown; error: { code?: string; message: string } | null }): T {
  if (r.error) throw new Error(`integration store: ${r.error.code ?? "error"}`);
  return r.data as T;
}

export function rpcStore(db: RpcClient): IntegrationStore {
  return {
    async claimRun(runId) {
      const rows = check<Record<string, unknown>[] | null>(
        await db.rpc("integration_claim_run", { p_run: runId }),
      );
      const row = rows?.[0];
      if (!row) return null;
      return {
        runId: String(row.run_id),
        connectionId: String(row.connection_id),
        organisationId: String(row.organisation_id),
        locationId: row.location_id == null ? null : String(row.location_id),
        provider: String(row.provider),
        config: row.config,
        credential: row.credential == null ? null : String(row.credential),
        attempt: Number(row.attempt),
      };
    },
    async finishRun(runId, o) {
      check(
        await db.rpc("integration_finish_run", {
          p_run: runId,
          p_status: o.status,
          p_records_in: o.recordsIn,
          p_created: o.status === "failed" ? 0 : o.created,
          p_updated: o.status === "failed" ? 0 : o.updated,
          p_skipped: o.status === "failed" ? 0 : o.skipped,
          p_error_code: o.status === "failed" ? o.code : null,
          p_error_detail: o.status === "failed" ? o.detail : null,
        }),
      );
    },
    async retryRun(runId, delaySeconds) {
      const id = check<string | null>(
        await db.rpc("integration_retry_run", { p_run: runId, p_delay_seconds: delaySeconds }),
      );
      return id ?? null;
    },
    async upsertRef(runId, ref) {
      return check<string>(
        await db.rpc("integration_upsert_ref", {
          p_run: runId,
          p_external_type: ref.externalType,
          p_external_id: ref.externalId,
          p_entity_type: ref.entityType,
          p_entity_id: ref.candidate,
        }),
      );
    },
    async finishWebhook(eventId, error) {
      check(await db.rpc("integration_finish_webhook", { p_event: eventId, p_error: error }));
    },
    hr: {
      async batch(runId) {
        return readBatch(check(await db.rpc("hr_partner_batch", { p_run: runId })));
      },
      async answers(runId, answers) {
        return check(await db.rpc("hr_partner_answers", { p_run: runId, p_answers: answers }));
      },
      async comeIn(runId, rows) {
        check(await db.rpc("hr_partner_come_in", { p_run: runId, p_rows: rows }));
      },
    },
  };
}

type MemoryRun = {
  id: string;
  connectionId: string;
  status: "queued" | "running" | "succeeded" | "partial" | "failed";
  attempt: number;
  outcome?: RunOutcome;
  notBefore?: number;
};

/** An in-memory store with the same rules as the SQL functions, for tests and development. */
export function memoryStore(
  connections: Record<
    string,
    Omit<ClaimedRun, "runId" | "attempt" | "connectionId"> & { active?: boolean }
  >,
  now: () => number = Date.now,
  hr: HrBatchStore = {
    batch: async () => null,
    answers: async () => ({ received: 0, refused: 0, open: 0 }),
    comeIn: async () => undefined,
  },
) {
  const runs = new Map<string, MemoryRun>();
  const refs = new Map<string, string>();
  const webhooks = new Map<string, { processed: boolean; error: string | null }>();
  const retried = new Set<string>();
  let seq = 0;
  const store: IntegrationStore = {
    hr,
    async claimRun(runId) {
      const r = runs.get(runId);
      const c = r && connections[r.connectionId];
      if (!r || !c || c.active === false || r.status !== "queued") return null;
      if (r.notBefore !== undefined && r.notBefore > now()) return null;
      r.status = "running";
      return { ...c, runId, connectionId: r.connectionId, attempt: r.attempt };
    },
    async finishRun(runId, outcome) {
      const r = runs.get(runId);
      if (!r || r.status !== "running") throw new Error("integration store: P0001");
      r.status = outcome.status;
      r.outcome = outcome;
    },
    async retryRun(runId, delaySeconds) {
      const r = runs.get(runId);
      if (!r || r.status !== "failed" || r.attempt >= 5 || retried.has(runId)) return null;
      const code = r.outcome?.status === "failed" ? r.outcome.code : null;
      if (code === "auth" || code === "config" || code === "validation") return null;
      // one successor per run, as integration_sync_runs_retry_of_key in SQL
      retried.add(runId);
      return addRun(r.connectionId, r.attempt + 1, now() + delaySeconds * 1000);
    },
    async upsertRef(runId, ref) {
      const r = runs.get(runId);
      if (!r || r.status !== "running") throw new Error("integration store: P0001");
      const k = `${r.connectionId}\u0000${ref.externalType}\u0000${ref.externalId}`;
      const existing = refs.get(k);
      if (existing) return existing;
      refs.set(k, ref.candidate);
      return ref.candidate;
    },
    async finishWebhook(eventId, error) {
      const w = webhooks.get(eventId);
      if (!w || w.processed) throw new Error("integration store: P0001");
      w.processed = true;
      w.error = error;
    },
  };
  function addRun(connectionId: string, attempt = 1, notBefore?: number): string {
    const id = `run-${++seq}`;
    runs.set(id, { id, connectionId, status: "queued", attempt, notBefore });
    return id;
  }
  return {
    store,
    runs,
    refs,
    webhooks,
    queueRun: (connectionId: string) => addRun(connectionId),
    addWebhook: (eventId: string) => webhooks.set(eventId, { processed: false, error: null }),
  };
}
