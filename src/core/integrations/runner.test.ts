import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { integrationRegistry } from "./index";
import { dedupeRecords, resolveRef } from "./external-refs";
import { readIntegrationFlags } from "./flags";
import { createRegistry } from "./registry";
import { MAX_CALLS_PER_RUN, MAX_RUN_ATTEMPTS, runClaimedSync, type RecordSink } from "./runner";
import { memoryStore } from "./store";
import type { AnyProvider, ExternalRecord } from "./types";

const TODAY = "2026-12-08";
const on = (...providers: string[]) =>
  readIntegrationFlags({
    INTEGRATIONS_ENABLED: "true",
    INTEGRATIONS_PROVIDERS: providers.join(","),
    NODE_ENV: "test",
  });
const conn = (provider: string, config: unknown = {}, extra: object = {}) => ({
  organisationId: "org-1",
  locationId: null,
  provider,
  config,
  credential: null,
  ...extra,
});
const quiet = { log: () => undefined, retry: { sleep: async () => undefined } };
let ids = 0;
const newId = () => `entity-${++ids}`;

describe("runClaimedSync with the mock providers", () => {
  it("claims once, maps every record, and records counts", async () => {
    const m = memoryStore({ c1: conn("mock_pms", { reference: "A1" }) });
    const run = m.queueRun("c1");
    const sink = vi.fn<RecordSink>(async () => undefined);
    const lines: string[] = [];
    const result = await runClaimedSync(run, {
      store: m.store,
      registry: integrationRegistry,
      flags: on("mock_pms"),
      today: TODAY,
      sink,
      newId,
      ...quiet,
      log: (l) => lines.push(l),
    });
    expect(result).toEqual({ status: "succeeded", created: 3, updated: 0, skipped: 0 });
    expect(m.runs.get(run)?.outcome).toEqual({
      status: "succeeded",
      recordsIn: 3,
      created: 3,
      updated: 0,
      skipped: 0,
    });
    expect(sink).toHaveBeenCalledTimes(3);
    expect(sink.mock.calls[0][0].data.day).toBe(TODAY);
    // the log line holds ids, codes and counts only
    expect(JSON.parse(lines[0])).toMatchObject({
      scope: "integrations",
      event: "sync_finished",
      counts: { created: 3 },
    });
    // a second claim of the same run does nothing
    expect(
      await runClaimedSync(run, {
        store: m.store,
        registry: integrationRegistry,
        flags: on("mock_pms"),
        today: TODAY,
        ...quiet,
      }),
    ).toEqual({
      status: "skipped",
    });
  });

  it("updates rather than duplicates records seen on an earlier sync", async () => {
    const m = memoryStore({ c1: conn("mock_reservations") });
    const deps = {
      store: m.store,
      registry: integrationRegistry,
      flags: on("mock_reservations"),
      today: TODAY,
      newId,
      ...quiet,
    };
    await runClaimedSync(m.queueRun("c1"), deps);
    const second = await runClaimedSync(m.queueRun("c1"), deps);
    expect(second).toEqual({ status: "succeeded", created: 0, updated: 3, skipped: 0 });
    expect(m.refs.size).toBe(3);
  });

  it("records a partial sync as partial", async () => {
    const m = memoryStore({ c1: conn("mock_epos", { simulate: "partial" }) });
    const result = await runClaimedSync(m.queueRun("c1"), {
      store: m.store,
      registry: integrationRegistry,
      flags: on("mock_epos"),
      today: TODAY,
      newId,
      ...quiet,
    });
    expect(result.status).toBe("partial");
  });

  it("fails a timed-out run after one provider call and queues a later retry", async () => {
    const m = memoryStore({ c1: conn("mock_spa_booking", { simulate: "timeout" }) }, () => 0);
    const sleep = vi.fn(async () => undefined);
    const run = m.queueRun("c1");
    const result = await runClaimedSync(run, {
      store: m.store,
      registry: integrationRegistry,
      flags: on("mock_spa_booking"),
      today: TODAY,
      log: () => undefined,
      retry: { sleep },
      random: () => 0,
    });
    expect(sleep).not.toHaveBeenCalled(); // one provider call per run; the database retries
    expect(result).toEqual({ status: "failed", code: "timeout", retryRunId: "run-2" });
    expect(m.runs.get(run)?.outcome).toEqual({
      status: "failed",
      recordsIn: 0,
      code: "timeout",
      detail: "simulated timeout",
    });
    expect(m.runs.get("run-2")).toMatchObject({ attempt: 2, notBefore: 15_000 });
  });

  it("caps a failure chain at MAX_RUN_ATTEMPTS provider calls (review M10)", async () => {
    let calls = 0;
    const flaky: AnyProvider = {
      key: "flaky",
      kind: "epos",
      isMock: true,
      capabilities: { pull: true, webhooks: false, push: false, fileExport: false },
      requiresCredential: false,
      configSchema: z.object({}),
      sync: async () => {
        calls++;
        throw Object.assign(new Error("x"), { name: "TimeoutError" });
      },
    };
    let t = 0;
    const m = memoryStore({ c1: conn("flaky") }, () => t);
    const deps = {
      store: m.store,
      registry: createRegistry([flaky]),
      flags: on("flaky"),
      today: TODAY,
      ...quiet,
      random: () => 0,
    };
    let run: string | null = m.queueRun("c1");
    while (run) {
      t += 10_000_000;
      const r = await runClaimedSync(run, deps);
      run = r.status === "failed" ? r.retryRunId : null;
    }
    expect(MAX_RUN_ATTEMPTS).toBe(5);
    expect(calls).toBe(MAX_RUN_ATTEMPTS);
  });

  it("makes one provider call per run even when a provider or caller asks for more (review N1)", async () => {
    let calls = 0;
    const greedy: AnyProvider = {
      key: "greedy",
      kind: "epos",
      isMock: true,
      capabilities: { pull: true, webhooks: false, push: false, fileExport: false },
      requiresCredential: false,
      configSchema: z.object({}),
      maxAttempts: 9,
      sync: async () => {
        calls++;
        throw Object.assign(new Error("x"), { name: "TimeoutError" });
      },
    };
    const m = memoryStore({ c1: conn("greedy") });
    const result = await runClaimedSync(m.queueRun("c1"), {
      store: m.store,
      registry: createRegistry([greedy]),
      flags: on("greedy"),
      today: TODAY,
      log: () => undefined,
      retry: { sleep: async () => undefined, maxAttempts: 7 },
      random: () => 0,
    });
    expect(result).toMatchObject({ status: "failed", code: "timeout" });
    expect(MAX_CALLS_PER_RUN).toBe(1);
    expect(calls).toBe(1);
  });

  it("queues at most one retry per failed run, however often it is asked (review N1)", async () => {
    const m = memoryStore({ c1: conn("mock_epos") });
    const run = m.queueRun("c1");
    await m.store.claimRun(run);
    await m.store.finishRun(run, { status: "failed", recordsIn: 0, code: "timeout", detail: null });
    const first = await m.store.retryRun(run, 0);
    expect(first).not.toBeNull();
    expect(await m.store.retryRun(run, 0)).toBeNull();
    expect(await m.store.retryRun(run, 0)).toBeNull();
  });

  it("does not retry a refused sign-in", async () => {
    const m = memoryStore({ c1: conn("mock_accounting", { simulate: "auth" }) });
    const result = await runClaimedSync(m.queueRun("c1"), {
      store: m.store,
      registry: integrationRegistry,
      flags: on("mock_accounting"),
      today: TODAY,
      ...quiet,
    });
    expect(result).toEqual({ status: "failed", code: "auth", retryRunId: null });
  });

  it("fails with config when the provider is switched off, unknown or misconfigured", async () => {
    const m = memoryStore({
      off: conn("mock_pms"),
      unknown: conn("nobody"),
      bad: conn("mock_pms", { simulate: "sometimes" }),
      nocred: conn("rezlynx", {
        siteId: "S",
        interfaceId: 1,
        operatorCode: "O",
        endpointUrl: "https://developers.azure-api.net/rezlynx-web-service/",
      }),
      payroll: conn("mock_payroll"),
    });
    const deps = (flags = on("mock_pms", "rezlynx", "mock_payroll")) => ({
      store: m.store,
      registry: integrationRegistry,
      flags,
      today: TODAY,
      ...quiet,
    });
    expect(await runClaimedSync(m.queueRun("off"), deps(readIntegrationFlags({})))).toMatchObject({
      code: "config",
    });
    expect(await runClaimedSync(m.queueRun("unknown"), deps())).toMatchObject({ code: "config" });
    expect(await runClaimedSync(m.queueRun("bad"), deps())).toMatchObject({ code: "config" });
    expect(await runClaimedSync(m.queueRun("nocred"), deps())).toMatchObject({
      code: "config",
      retryRunId: null,
    });
    // payroll is a file export: there is nothing to pull
    expect(await runClaimedSync(m.queueRun("payroll"), deps())).toMatchObject({ code: "config" });
  });

  it("reports an unexpected error as a fault without its message", async () => {
    const boom: AnyProvider = {
      key: "boom",
      kind: "hr",
      isMock: true,
      capabilities: { pull: true, webhooks: false, push: false, fileExport: false },
      requiresCredential: false,
      configSchema: z.object({}),
      maxAttempts: 1,
      sync: async () => {
        throw new Error("guest Jane Smith, room 12");
      },
    };
    const m = memoryStore({ c1: conn("boom") });
    const run = m.queueRun("c1");
    const result = await runClaimedSync(run, {
      store: m.store,
      registry: createRegistry([boom]),
      flags: on("boom"),
      today: TODAY,
      ...quiet,
      random: () => 0,
    });
    expect(result).toMatchObject({ status: "failed", code: "fault" });
    expect(JSON.stringify(m.runs.get(run))).not.toContain("Jane");
  });
});

describe("external references", () => {
  const rec = (id: string, n: number, type = "reservation"): ExternalRecord => ({
    externalType: type,
    externalId: id,
    entityType: "table_reservation",
    data: { n },
  });

  it("keeps the last copy of a repeated record and drops invalid ones", () => {
    const { records, skipped } = dedupeRecords([
      rec("A", 1),
      rec("B", 1),
      rec("A", 2),
      rec("", 1),
      rec("C", 1, "Bad-Type"),
    ]);
    expect(records.map((r) => [r.externalId, r.data.n])).toEqual([
      ["B", 1],
      ["A", 2],
    ]);
    expect(skipped).toBe(3);
  });

  it("tells new records from known ones through the store", async () => {
    const m = memoryStore({ c1: conn("mock_pms") });
    const run = m.queueRun("c1");
    await m.store.claimRun(run);
    expect(await resolveRef(m.store, run, rec("A", 1), () => "x1")).toEqual({
      entityId: "x1",
      isNew: true,
    });
    expect(await resolveRef(m.store, run, rec("A", 1), () => "x2")).toEqual({
      entityId: "x1",
      isNew: false,
    });
    // the same external id under another type is a different record
    expect(await resolveRef(m.store, run, rec("A", 1, "sale"), () => "x3")).toEqual({
      entityId: "x3",
      isNew: true,
    });
  });
});
