// The integration sync worker (mock providers only). It takes integration.sync.<provider> jobs
// from the backend job queue (private.jobs, through the service-role-only wrappers in
// 20261209410100), runs each job's sync run with the runner, and completes or fails the job.
//
// Where it runs: with the service role, outside the web app, which deliberately has no
// service-role client (CLAUDE.md). The entry point is the integrations-sync Edge Function
// stub (supabase/functions/integrations-sync), which is not deployed. Imports here and in
// everything this file reaches use explicit ".ts" paths and no "@/" aliases or server-only
// code, so the same file runs under Node (Vitest) and Deno.
//
// Gates, in order; while any is shut the worker refuses and leaves every job untouched:
//   1. the deployment flag INTEGRATIONS_ENABLED (flags.ts): the queue is not even asked;
//   2. the database: integrations_enabled and integrations_allow_mocks must be 'on' and a mock
//      provider switched on (integration_sync_worker_status);
//   3. the providers this deployment lists (INTEGRATIONS_PROVIDERS) that are mocks and that
//      the database allows. Only those kinds are claimed, and the claim re-checks gate 2.
// Real providers are never run here: the registry holds the mock providers only, and the
// transport is always noNetwork, so nothing leaves Taventra Hub.
import { isProviderEnabled, type IntegrationFlags } from "./flags.ts";
import { createRegistry } from "./registry.ts";
import { reportIntegration } from "./errors.ts";
import {
  mockAccounting,
  mockApplicantSystem,
  mockEpos,
  mockHealthScheme,
  mockJobBoard,
  mockPayroll,
  mockPension,
  mockPms,
  mockReservations,
  mockSpaBooking,
} from "./providers/mock.ts";
import { runClaimedSync, type RunDeps, type RunResult } from "./runner.ts";
import type { RpcClient } from "./store.ts";
import { noNetwork } from "./types.ts";

/** Job kinds are SYNC_JOB_PREFIX + provider key (20261209410000). */
export const SYNC_JOB_PREFIX = "integration.sync.";
/** Jobs taken per call: few, so one call ends well inside the queue's 5-minute lease. */
export const DEFAULT_JOB_LIMIT = 5;
/** Stop starting new runs after this long; integration_finish_run allows 15 minutes. */
export const DEFAULT_TIME_LIMIT_MS = 120_000;

/** The providers this worker may run: development mocks only. */
export const mockRegistry = createRegistry([
  mockPms,
  mockEpos,
  mockReservations,
  mockSpaBooking,
  mockAccounting,
  mockPayroll,
  mockPension,
  mockJobBoard,
  mockApplicantSystem,
  mockHealthScheme,
]);

export type SyncJob = {
  jobId: number;
  /** null when the job's payload holds no valid run id. */
  runId: string | null;
  provider: string;
  attempts: number;
  maxAttempts: number;
};

export interface SyncJobQueue {
  status(): Promise<{ enabled: boolean; kinds: string[] }>;
  /** Claims up to `limit` jobs of the asked-for kinds that the database also allows. */
  claim(worker: string, limit: number, kinds: string[] | null): Promise<SyncJob[]>;
  complete(jobId: number, worker: string): Promise<boolean>;
  /** 'queued' (retried after back-off), 'dead', or null when the worker no longer held it. */
  fail(jobId: number, worker: string, error: string, retry: boolean): Promise<string | null>;
}

export type WorkerDeps = Omit<RunDeps, "registry" | "transport" | "today"> & {
  queue: SyncJobQueue;
  workerId: string;
  /** London calendar date, YYYY-MM-DD; today by default. */
  today?: string;
  limit?: number;
  timeLimitMs?: number;
  now?: () => number;
};

export type WorkerResult =
  | { status: "refused"; reason: "app_disabled" | "switched_off" | "provider_disabled" }
  | {
      status: "ran";
      claimed: number;
      completed: number;
      skipped: number;
      failed: number;
      released: number;
      /** Finished, but another worker held the job by then (its lease had run out). */
      lost: number;
      runs: RunResult[];
    };

/** The London calendar date of `at`, YYYY-MM-DD. */
export function londonToday(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** The kinds this deployment may run: mock providers it lists, that the database allows. */
function runnableKinds(allowed: readonly string[], flags: IntegrationFlags): string[] {
  return mockRegistry
    .list()
    .filter((p) => p.isMock && isProviderEnabled(p, flags))
    .map((p) => SYNC_JOB_PREFIX + p.key)
    .filter((k) => allowed.includes(k));
}

export async function runSyncWorker(deps: WorkerDeps): Promise<WorkerResult> {
  const log = deps.log;
  if (!deps.flags.enabled) {
    reportIntegration({ event: "worker_refused", provider: "all", code: "app_disabled" }, log);
    return { status: "refused", reason: "app_disabled" };
  }
  const status = await deps.queue.status();
  if (!status.enabled) {
    reportIntegration({ event: "worker_refused", provider: "all", code: "switched_off" }, log);
    return { status: "refused", reason: "switched_off" };
  }
  const kinds = runnableKinds(status.kinds, deps.flags);
  if (kinds.length === 0) {
    reportIntegration({ event: "worker_refused", provider: "all", code: "provider_disabled" }, log);
    return { status: "refused", reason: "provider_disabled" };
  }

  const now = deps.now ?? Date.now;
  const started = now();
  const timeLimit = deps.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS;
  const jobs = await deps.queue.claim(deps.workerId, deps.limit ?? DEFAULT_JOB_LIMIT, kinds);
  const result = {
    status: "ran" as const,
    claimed: jobs.length,
    completed: 0,
    skipped: 0,
    failed: 0,
    released: 0,
    lost: 0,
    runs: [] as RunResult[],
  };
  const today = deps.today ?? londonToday();

  for (const job of jobs) {
    if (now() - started >= timeLimit) {
      // Not started: hand it back for the next call (counts as an attempt on the queue).
      await deps.queue.fail(job.jobId, deps.workerId, "worker time limit", true);
      result.released++;
      continue;
    }
    const provider = mockRegistry.get(job.provider);
    if (!job.runId || !provider || !provider.isMock) {
      // Never retried: the payload or the provider will not change.
      await deps.queue.fail(job.jobId, deps.workerId, "not a mock sync job", false);
      result.failed++;
      continue;
    }
    try {
      const run = await runClaimedSync(job.runId, {
        ...deps,
        registry: mockRegistry,
        transport: noNetwork,
        today,
      });
      result.runs.push(run);
      // The run's outcome (and its own retry, a new run with a new job) is recorded by the
      // runner; the job is done either way.
      // false: the lease ran out and another worker took the job (review M5). The run is
      // single-use, so nothing ran twice; only the count differs.
      if (await deps.queue.complete(job.jobId, deps.workerId)) result.completed++;
      else result.lost++;
      if (run.status === "skipped") result.skipped++;
    } catch {
      // The store or the queue failed (not the provider): try the job again after back-off.
      await deps.queue.fail(job.jobId, deps.workerId, "worker error", true);
      result.failed++;
    }
  }
  reportIntegration(
    {
      event: "worker_finished",
      provider: "mock",
      counts: {
        claimed: result.claimed,
        completed: result.completed,
        skipped: result.skipped,
        failed: result.failed,
        released: result.released,
        lost: result.lost,
      },
    },
    log,
  );
  return result;
}

function check<T>(r: { data: unknown; error: { code?: string; message: string } | null }): T {
  if (r.error) throw new Error(`integration queue: ${r.error.code ?? "error"}`);
  return r.data as T;
}

/** The queue through the service-role-only SQL wrappers (20261209410100). */
export function rpcSyncJobQueue(db: RpcClient): SyncJobQueue {
  return {
    async status() {
      const rows = check<{ enabled: boolean; kinds: string[] | null }[] | null>(
        await db.rpc("integration_sync_worker_status", {}),
      );
      const row = rows?.[0];
      return { enabled: row?.enabled === true, kinds: row?.kinds ?? [] };
    },
    async claim(worker, limit, kinds) {
      const rows = check<Record<string, unknown>[] | null>(
        await db.rpc("integration_claim_sync_jobs", {
          p_worker: worker,
          p_limit: limit,
          p_kinds: kinds,
        }),
      );
      return (rows ?? []).map((row) => ({
        jobId: Number(row.job_id),
        runId: row.run_id == null ? null : String(row.run_id),
        provider: String(row.provider),
        attempts: Number(row.attempts),
        maxAttempts: Number(row.max_attempts),
      }));
    },
    async complete(jobId, worker) {
      return (
        check<boolean | null>(
          await db.rpc("integration_complete_sync_job", { p_job: jobId, p_worker: worker }),
        ) === true
      );
    },
    async fail(jobId, worker, error, retry) {
      return check<string | null>(
        await db.rpc("integration_fail_sync_job", {
          p_job: jobId,
          p_worker: worker,
          p_error: error,
          p_retry: retry,
        }),
      );
    },
  };
}
