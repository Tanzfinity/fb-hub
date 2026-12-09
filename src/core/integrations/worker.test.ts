import { afterEach, describe, expect, it, vi } from "vitest";
import { readIntegrationFlags } from "./flags";
import { memoryStore } from "./store";
import {
  londonToday,
  mockRegistry,
  rpcSyncJobQueue,
  runSyncWorker,
  SYNC_JOB_PREFIX,
  type SyncJob,
  type SyncJobQueue,
} from "./worker";

const TODAY = "2026-12-08";
const flags = (providers = "mock_pms", enabled = "true") =>
  readIntegrationFlags({
    INTEGRATIONS_ENABLED: enabled,
    INTEGRATIONS_PROVIDERS: providers,
    NODE_ENV: "test",
  });
const conn = (provider: string, config: unknown = {}) => ({
  organisationId: "org-1",
  locationId: null,
  provider,
  config,
  credential: null,
});

/** A queue with the rules of the SQL wrappers: claims only allowed, asked-for kinds. */
function fakeQueue(jobs: SyncJob[], allowedKinds: string[]) {
  const state = new Map(jobs.map((j) => [j.jobId, { job: j, status: "queued" as string }]));
  const calls: string[] = [];
  const queue: SyncJobQueue = {
    async status() {
      calls.push("status");
      return { enabled: allowedKinds.length > 0, kinds: allowedKinds };
    },
    async claim(_worker, limit, kinds) {
      calls.push("claim");
      const ok = allowedKinds.filter((k) => kinds === null || kinds.includes(k));
      const out: SyncJob[] = [];
      for (const s of state.values()) {
        if (out.length >= limit) break;
        if (s.status === "queued" && ok.includes(SYNC_JOB_PREFIX + s.job.provider)) {
          s.status = "running";
          out.push({ ...s.job, attempts: s.job.attempts + 1 });
        }
      }
      return out;
    },
    async complete(id) {
      calls.push(`complete:${id}`);
      const s = state.get(id);
      if (!s || s.status !== "running") return false;
      s.status = "done";
      return true;
    },
    async fail(id, _w, _e, retry) {
      calls.push(`fail:${id}:${retry}`);
      const s = state.get(id);
      if (!s) return null;
      s.status = retry ? "queued" : "dead";
      return s.status;
    },
  };
  return { queue, state, calls };
}

const job = (jobId: number, runId: string | null, provider = "mock_pms"): SyncJob => ({
  jobId,
  runId,
  provider,
  attempts: 0,
  maxAttempts: 3,
});
const quiet = { log: () => undefined, today: TODAY, workerId: "w-1" };

afterEach(() => vi.restoreAllMocks());

describe("runSyncWorker refuses while switched off", () => {
  it("does not touch the queue when the deployment flag is off", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const q = fakeQueue([job(1, m.queueRun("c1"))], ["integration.sync.mock_pms"]);
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags("mock_pms", "false"),
    });
    expect(result).toEqual({ status: "refused", reason: "app_disabled" });
    expect(q.calls).toEqual([]);
    expect(q.state.get(1)?.status).toBe("queued");
  });

  it("claims nothing while the database kill switch (or every provider) is off", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const q = fakeQueue([job(1, m.queueRun("c1"))], []);
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
    });
    expect(result).toEqual({ status: "refused", reason: "switched_off" });
    expect(q.calls).toEqual(["status"]);
    expect(q.state.get(1)?.status).toBe("queued");
  });

  it("claims nothing when the deployment allows none of the database's providers", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const q = fakeQueue([job(1, m.queueRun("c1"))], ["integration.sync.mock_pms"]);
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags("mock_epos"),
    });
    expect(result).toEqual({ status: "refused", reason: "provider_disabled" });
    expect(q.calls).toEqual(["status"]);
    expect(q.state.get(1)?.status).toBe("queued");
  });

  it("never asks for a real provider, even when the deployment lists one", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const q = fakeQueue([job(1, m.queueRun("c1"))], ["integration.sync.mock_pms"]);
    const claim = vi.spyOn(q.queue, "claim");
    await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags("rezlynx,mock_pms"),
    });
    expect(claim).toHaveBeenCalledWith("w-1", expect.any(Number), ["integration.sync.mock_pms"]);
  });
});

describe("runSyncWorker with the mock providers", () => {
  it("runs a claimed mock job through the runner and completes it", async () => {
    const m = memoryStore({ c1: conn("mock_pms", { reference: "A1" }) });
    const run = m.queueRun("c1");
    const q = fakeQueue([job(1, run)], ["integration.sync.mock_pms"]);
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
    });
    expect(result).toMatchObject({ status: "ran", claimed: 1, completed: 1, failed: 0 });
    expect(m.runs.get(run)?.status).toBe("succeeded");
    expect(q.state.get(1)?.status).toBe("done");
  });

  it("records a provider failure on the run and still completes the job", async () => {
    const m = memoryStore({ c1: conn("mock_pms", { simulate: "timeout" }) });
    const run = m.queueRun("c1");
    const q = fakeQueue([job(1, run)], ["integration.sync.mock_pms"]);
    await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
      random: () => 0,
    });
    expect(m.runs.get(run)?.status).toBe("failed");
    // the run's own retry is a new run (with its own job), not a job retry
    expect(m.runs.size).toBe(2);
    expect(q.state.get(1)?.status).toBe("done");
  });

  it("does not count a job as completed when the worker no longer held it", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const q = fakeQueue([job(1, m.queueRun("c1"))], ["integration.sync.mock_pms"]);
    vi.spyOn(q.queue, "complete").mockResolvedValue(false);
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
    });
    expect(result).toMatchObject({ status: "ran", claimed: 1, completed: 0, lost: 1 });
  });

  it("completes a job whose run cannot be claimed (taken, overdue or switched off)", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const run = m.queueRun("c1");
    await m.store.claimRun(run);
    const q = fakeQueue([job(1, run)], ["integration.sync.mock_pms"]);
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
    });
    expect(result).toMatchObject({ status: "ran", claimed: 1, completed: 1, skipped: 1 });
    expect(q.state.get(1)?.status).toBe("done");
  });

  it("sends a job with no run id, or a provider that is not a mock, to the dead letters", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const q = fakeQueue(
      [job(1, null), job(2, m.queueRun("c1"), "rezlynx")],
      ["integration.sync.mock_pms", "integration.sync.rezlynx"],
    );
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
    });
    // job 2 is never claimed: the worker asks for mock kinds only
    expect(q.state.get(2)?.status).toBe("queued");
    expect(q.state.get(1)?.status).toBe("dead");
    expect(result).toMatchObject({ status: "ran", claimed: 1, failed: 1 });
  });

  it("puts the job back for a later attempt when the store fails", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const run = m.queueRun("c1");
    vi.spyOn(m.store, "claimRun").mockRejectedValue(new Error("integration store: 08006"));
    const q = fakeQueue([job(1, run)], ["integration.sync.mock_pms"]);
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
    });
    expect(result).toMatchObject({ status: "ran", claimed: 1, failed: 1 });
    expect(q.calls).toContain("fail:1:true");
    expect(q.state.get(1)?.status).toBe("queued");
  });

  it("makes no network call", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const m = memoryStore({ c1: conn("mock_pms") });
    const q = fakeQueue([job(1, m.queueRun("c1"))], ["integration.sync.mock_pms"]);
    await runSyncWorker({ ...quiet, queue: q.queue, store: m.store, flags: flags() });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("stops taking jobs at its time limit and hands the rest back", async () => {
    const m = memoryStore({ c1: conn("mock_pms"), c2: conn("mock_pms") });
    const q = fakeQueue(
      [job(1, m.queueRun("c1")), job(2, m.queueRun("c2"))],
      ["integration.sync.mock_pms"],
    );
    let t = 0;
    const result = await runSyncWorker({
      ...quiet,
      queue: q.queue,
      store: m.store,
      flags: flags(),
      timeLimitMs: 1000,
      now: () => (t += 600),
    });
    expect(result).toMatchObject({ claimed: 2, completed: 1, released: 1 });
    expect(q.state.get(2)?.status).toBe("queued");
  });
});

describe("mock registry and helpers", () => {
  it("holds mock providers only", () => {
    expect(mockRegistry.list().length).toBeGreaterThan(0);
    expect(mockRegistry.list().every((p) => p.isMock)).toBe(true);
    expect(mockRegistry.get("rezlynx")).toBeUndefined();
  });

  it("gives the London calendar date", () => {
    expect(londonToday(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    expect(londonToday(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12-31");
  });

  it("calls the service-role queue functions with the right arguments", async () => {
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "integration_sync_worker_status")
        return { data: [{ enabled: true, kinds: ["integration.sync.mock_pms"] }], error: null };
      if (fn === "integration_claim_sync_jobs")
        return {
          data: [{ job_id: 7, run_id: "r-1", provider: "mock_pms", attempts: 1, max_attempts: 3 }],
          error: null,
        };
      if (fn === "integration_complete_sync_job") return { data: true, error: null };
      return { data: "queued", error: null };
    });
    const q = rpcSyncJobQueue({ rpc });
    expect(await q.status()).toEqual({ enabled: true, kinds: ["integration.sync.mock_pms"] });
    expect(await q.claim("w", 5, ["integration.sync.mock_pms"])).toEqual([
      { jobId: 7, runId: "r-1", provider: "mock_pms", attempts: 1, maxAttempts: 3 },
    ]);
    expect(rpc).toHaveBeenCalledWith("integration_claim_sync_jobs", {
      p_worker: "w",
      p_limit: 5,
      p_kinds: ["integration.sync.mock_pms"],
    });
    expect(await q.complete(7, "w")).toBe(true);
    expect(await q.fail(7, "w", "x", true)).toBe("queued");
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "no" } } as never);
    await expect(q.status()).rejects.toThrow("integration queue: 42501");
  });
});
