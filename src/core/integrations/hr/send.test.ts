import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { IntegrationError } from "../errors";
import { readIntegrationFlags } from "../flags";
import { createRegistry } from "../registry";
import { MAX_RUN_ATTEMPTS, runClaimedSync } from "../runner";
import { memoryStore, rpcStore } from "../store";
import type { AnyProvider } from "../types";
import { mockRegistry } from "../worker";
import { readBatch, type HrBatchStore, type LineAnswer, type SendBatch } from "./send";
import { HR_KINDS, HR_SHAPE, SHAPE_VERSION, WORDS_IN, type HrKind } from "./shape";

const person = (key: string, n: number) => ({
  key,
  data: { person_ref: `p${n}`, name: `Secret Name ${n}`, payroll_number: `PAY-${n}` },
});

/** The database's side, in memory: lines without an answer are given again. */
function db(over: Partial<Omit<SendBatch, "version">> = {}) {
  const lines = over.lines ?? [person("l1", 1), person("l2", 2), person("l3", 3)];
  const done = new Map<string, LineAnswer>();
  const came: Record<string, string>[][] = [];
  const hr: HrBatchStore = {
    batch: async () => ({
      key: "batch-1",
      kind: "payroll",
      practice: false,
      from: "2026-11-01",
      to: "2026-11-30",
      replaces: null,
      fields: ["person_ref", "name", "payroll_number"],
      ...over,
      lines: lines.filter((l) => !done.has(l.key)),
    }),
    answers: async (_run, answers) => {
      for (const a of answers) done.set(a.key, a);
      const all = [...done.values()];
      return {
        received: all.filter((a) => a.ok).length,
        refused: all.filter((a) => !a.ok).length,
        open: lines.length - done.size,
      };
    },
    comeIn: async (_run, rows) => void came.push(rows),
  };
  return { hr, done, came };
}

const company = (send: AnyProvider["send"], over: Partial<AnyProvider> = {}): AnyProvider => ({
  key: "t_payroll",
  kind: "payroll",
  isMock: false,
  capabilities: { pull: false, webhooks: false, push: true, fileExport: true },
  requiresCredential: false,
  configSchema: z.object({}),
  send,
  ...over,
});

function setUp(d: ReturnType<typeof db>, provider: AnyProvider) {
  let now = 1_000_000_000;
  const m = memoryStore(
    {
      c1: {
        organisationId: "o",
        locationId: null,
        provider: provider.key,
        config: {},
        credential: null,
      },
    },
    () => now,
    d.hr,
  );
  const logs: string[] = [];
  const run = (id: string) =>
    runClaimedSync(id, {
      store: m.store,
      registry: createRegistry([provider]),
      flags: readIntegrationFlags({
        INTEGRATIONS_ENABLED: "true",
        INTEGRATIONS_PROVIDERS: provider.key,
        NODE_ENV: "test",
      }),
      today: "2026-12-05",
      log: (l) => logs.push(l),
    });
  return { m, run, logs, later: () => (now += 86_400_000) };
}

describe("sending a batch", () => {
  it("sends once, with the layout's version, and keeps what came back", async () => {
    const d = db();
    const send = vi.fn(async (_c: unknown, b: SendBatch) => ({
      answers: b.lines.map((l, i) => ({ key: l.key, ok: i !== 1, code: "unknown_person" })),
      comeIn: [{ person_ref: "p1", pay_slip_on: "2026-12-05" }],
    }));
    const s = setUp(d, company(send));
    expect(await s.run(s.m.queueRun("c1"))).toEqual({
      status: "succeeded",
      created: 2,
      updated: 0,
      skipped: 1,
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toMatchObject({ key: "batch-1", version: SHAPE_VERSION });
    expect(d.came).toEqual([[{ person_ref: "p1", pay_slip_on: "2026-12-05" }]]);
  });

  it("sends only the lines without an answer again, with the same keys, five tries at most", async () => {
    const d = db();
    const got: string[][] = [];
    const s = setUp(
      d,
      company(async (_c, b) => {
        got.push([b.key, ...b.lines.map((l) => l.key)]);
        return {
          answers:
            got.length === 1
              ? [
                  { key: "l1", ok: true },
                  { key: "l9", ok: true },
                ]
              : [],
          comeIn: [],
        };
      }),
    );
    let id: string | null = s.m.queueRun("c1");
    while (id) {
      const r = await s.run(id);
      expect(r).toMatchObject({ status: "failed", code: "timeout" });
      id = r.status === "failed" ? r.retryRunId : null;
      s.later();
    }
    expect(got).toHaveLength(MAX_RUN_ATTEMPTS);
    expect(got[0]).toEqual(["batch-1", "l1", "l2", "l3"]);
    expect(new Set(got.slice(1).map((g) => g.join()))).toEqual(new Set(["batch-1,l2,l3"]));
    expect([...d.done.keys()]).toEqual(["l1"]);
  });

  it("takes out a field that isn't allowed, even when the database gave it", async () => {
    const d = db({
      fields: ["person_ref", "name", "bank_number"],
      lines: [{ key: "l1", data: { ...person("l1", 1).data, ni_number: "X", bank_number: "1" } }],
    });
    let sent: SendBatch | null = null;
    const s = setUp(
      d,
      company(async (_c, b) => {
        sent = b;
        return { answers: [{ key: "l1", ok: true }], comeIn: [] };
      }),
    );
    await s.run(s.m.queueRun("c1"));
    expect(sent!.fields).toEqual(["person_ref", "name"]);
    expect(sent!.lines).toEqual([{ key: "l1", data: { person_ref: "p1", name: "Secret Name 1" } }]);
  });

  it("never lets a company's error text, with somebody's details in it, reach a run or a log", async () => {
    for (const error of [
      new Error("Secret Name 1 has a wrong number PAY-1"),
      new IntegrationError("validation", "Secret Name 1 PAY-1"),
    ]) {
      const s = setUp(
        db(),
        company(async () => {
          throw error;
        }),
      );
      const id = s.m.queueRun("c1");
      expect((await s.run(id)).status).toBe("failed");
      const kept = JSON.stringify([s.logs, s.m.runs.get(id)]);
      expect(kept).toContain("sending failed");
      expect(kept).not.toMatch(/Secret|PAY-/);
    }
  });

  it("sends nothing when the database says stop, for another kind, or when practice meets real", async () => {
    const cases: [Partial<SendBatch>, Partial<AnyProvider>][] = [
      [{ practice: true }, {}],
      [{ practice: false }, { isMock: true }],
      [{ kind: "pension" }, {}],
      [{}, { capabilities: { pull: false, webhooks: false, push: false, fileExport: false } }],
    ];
    for (const [batch, over] of cases) {
      const send = vi.fn();
      const s = setUp(db(batch), company(send, over));
      expect(await s.run(s.m.queueRun("c1"))).toEqual({
        status: "failed",
        code: "config",
        retryRunId: null,
      });
      expect(send).not.toHaveBeenCalled();
    }
    const send = vi.fn();
    const d = db();
    d.hr.batch = async () => ({ stop: "off" });
    const s = setUp(d, company(send));
    expect(await s.run(s.m.queueRun("c1"))).toMatchObject({ status: "failed", code: "config" });
    expect(send).not.toHaveBeenCalled();
  });

  it("calls nobody when there is nothing left to send", async () => {
    const send = vi.fn();
    const s = setUp(db({ lines: [] }), company(send));
    expect(await s.run(s.m.queueRun("c1"))).toMatchObject({ status: "succeeded", created: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("reads an answer it doesn't understand as a stop", () => {
    expect(readBatch(null)).toBeNull();
    expect(readBatch({ stop: "off" })).toEqual({ stop: "off" });
    expect(readBatch({ key: "x", kind: "shoes", practice: false, fields: [], lines: [] })).toEqual({
      stop: "layout",
    });
    expect(readBatch({ key: "x", kind: "payroll", fields: [], lines: [] })).toEqual({
      stop: "layout",
    });
  });

  it("asks the three service functions, and keeps their error codes only", async () => {
    const rpc = vi.fn(async (fn: string) =>
      fn === "hr_partner_come_in"
        ? { data: null, error: { code: "P0001", message: "Secret Name" } }
        : {
            data:
              fn === "hr_partner_batch" ? { stop: "off" } : { received: 1, refused: 0, open: 0 },
            error: null,
          },
    );
    const store = rpcStore({ rpc });
    expect(await store.hr.batch("r")).toEqual({ stop: "off" });
    expect(await store.hr.answers("r", [])).toEqual({ received: 1, refused: 0, open: 0 });
    await expect(store.hr.comeIn("r", [])).rejects.toThrow(/^integration store: P0001$/);
  });
});

describe("the practice companies", () => {
  const batch = (kind: HrKind): SendBatch => ({
    key: "b",
    kind,
    version: SHAPE_VERSION,
    practice: true,
    from: null,
    to: null,
    replaces: null,
    fields: [],
    lines: [1, 2, 3].map((n) => ({
      key: `l${n}`,
      data: { person_ref: `practice-0${n}`, vacancy_ref: "practice-job" },
    })),
  });
  const ctx = (simulate: string) => ({
    connectionId: "c",
    organisationId: "o",
    locationId: null,
    config: { simulate },
    credential: null,
    transport: async () => {
      throw new Error("no network in practice");
    },
    today: "2026-12-05",
  });

  it("answers for every kind in the common layout, without calling anybody", async () => {
    for (const kind of HR_KINDS) {
      const p = mockRegistry.byKind(kind)[0];
      const r = await p.send!(ctx("none"), batch(kind));
      expect(r.answers).toHaveLength(3);
      expect(r.comeIn.length).toBeGreaterThan(0);
      const known = HR_SHAPE[kind].in.map((x) => x.key);
      for (const row of r.comeIn)
        for (const [k, v] of Object.entries(row)) {
          expect(known).toContain(k);
          const words = WORDS_IN[kind]?.[k];
          if (words) expect(words).toContain(v);
        }
    }
  });

  it("can stop halfway or fail on purpose", async () => {
    const p = mockRegistry.byKind("payroll")[0];
    expect((await p.send!(ctx("partial"), batch("payroll"))).answers).toHaveLength(2);
    await expect(p.send!(ctx("timeout"), batch("payroll"))).rejects.toMatchObject({
      code: "timeout",
    });
  });
});
