import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createLogger } from "@/lib/log/logger";
import { MemoryAuditStore } from "./audit";
import { askManagerCopilot, type CopilotDeps } from "./copilot";
import { fakeDb, PACK, PERSONAS, translator } from "./eval/harness";
import { unfenceToolData } from "./orchestrator";
import { mock, MockProvider } from "./providers/mock";
import {
  copilotRegistry,
  MASKED_ACTION_KINDS,
  MASKED_INCIDENT_KINDS,
  OPERATIONAL_TOOLS,
} from "./tools/operational";

/** Second review: N1 (live runs recorded as live), N3 (audit failure) and N4 (labels). */

const LIVE = { paused: false, liveMode: true, monthlyBudgetPence: 500, usedMillipence: 0 };

function allOn() {
  vi.stubEnv("AI_CORE_KILL_SWITCH", "");
  vi.stubEnv("AI_CORE_LIVE", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("AI_CORE_RUN_SECRET", "test-run-secret-not-real-0123456789");
}

function deps(audit: MemoryAuditStore, provider?: MockProvider, extra: Partial<CopilotDeps> = {}) {
  const scope = PERSONAS.owner;
  const db = fakeDb(scope);
  const d: CopilotDeps = {
    scope,
    db: db.db,
    t: translator(),
    audit,
    registry: copilotRegistry(),
    pack: PACK,
    requestedLevel: 1,
    liveAvailable: !!provider,
    liveProvider: provider ? () => provider : undefined,
    ...extra,
  };
  return { deps: d, calls: db.calls };
}

describe("A failed audit write fails the run (N3)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("withholds the result, stops further tools, logs it and closes the run as error", async () => {
    allOn();
    const lines: Record<string, unknown>[] = [];
    const log = createLogger({ level: "debug", sink: (_l, line) => lines.push(JSON.parse(line)) });
    const audit = new MemoryAuditStore({ ...LIVE });
    audit.recordToolCall = async () => {
      throw new Error("audit refused");
    };
    const provider = new MockProvider([
      mock.toolCalls([{ name: "certificates_expiring", input: { days: 30 } }]),
      mock.toolCalls([{ name: "action_centre_items" }]),
      mock.answer([{ text: "Nothing could be checked.", label: "unknown" }]),
    ]);
    const { deps: d, calls } = deps(audit, provider, { log });
    const r = await askManagerCopilot(d, "Which certificates are expiring?");

    // The personal-data tool ran once; its rows never reached the model or the answer.
    const toolResults = provider.requests
      .flatMap((q) => q.messages)
      .flatMap((m): { type: string; content?: unknown }[] =>
        Array.isArray(m.content) ? [...m.content] : [],
      )
      .filter((b) => b.type === "tool_result")
      .map((b) => JSON.parse(unfenceToolData(String(b.content))));
    expect(toolResults.length).toBeGreaterThan(0);
    for (const t of toolResults) {
      expect(t.status).toBe("error");
      expect(t.data).toBeUndefined();
    }
    expect(r.sources).toEqual([]);
    expect(r.payloads).toEqual([]);
    // The certificates tool read its tables; the Action Centre tool, asked for after the
    // failure, never ran.
    expect(calls.some((c) => c.name === "certificates")).toBe(true);
    expect(calls.some((c) => c.name === "action_centre")).toBe(false);
    expect(r.outcome).toBe("error");
    expect([...audit.runs.values()][0].finish?.outcome).toBe("error");
    expect(lines.some((l) => l.msg === "ai.tool_call_audit_failed")).toBe(true);
  });

  it("does the same in practice mode", async () => {
    const audit = new MemoryAuditStore();
    let n = 0;
    const original = audit.recordToolCall.bind(audit);
    audit.recordToolCall = async (runId, call) => {
      n += 1;
      if (n === 1) throw new Error("audit refused");
      return original(runId, call);
    };
    const { deps: d } = deps(audit);
    const r = await askManagerCopilot(d, "What needs my attention today?");
    expect(n).toBe(1);
    expect(r.outcome).toBe("error");
    expect(r.sources).toEqual([]);
  });
});

describe("A live run is recorded as live (N1)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("a live run that falls back to practice closes as its live provider, with fallback", async () => {
    allOn();
    const audit = new MemoryAuditStore({ ...LIVE });
    const provider = new MockProvider([{ fail: "invalid_request" }]);
    const r = await askManagerCopilot(deps(audit, provider).deps, "What needs my attention?");
    expect(r.mode).toBe("live");
    expect(r.fallback).toBe(true);
    const run = [...audit.runs.values()][0];
    expect(run.mode).toBe("live");
    expect(run.finish?.provider).toBe("mock");
    expect(run.finish?.fallback).toBe(true);
  });

  it("the store refuses a live run closed as practice", async () => {
    const audit = new MemoryAuditStore({ ...LIVE });
    const id = await audit.beginRun({
      kind: "copilot",
      mode: "live",
      locationId: null,
      question: "q?",
      level: 1,
      requestId: null,
    });
    await expect(
      audit.finishRun(id, {
        outcome: "answered",
        provider: "practice",
        model: null,
        inputTokens: 0,
        outputTokens: 0,
        costMillipence: 20000,
        fallback: false,
        guardRemoved: 0,
        answer: [],
      }),
    ).rejects.toMatchObject({ name: "AiAuditError" });
  });
});

describe("Tools whose titles can name people (N4)", () => {
  it("the Action Centre and incident tools are labelled personal", () => {
    const label = Object.fromEntries(OPERATIONAL_TOOLS.map((t) => [t.name, t.sensitivity]));
    expect(label.action_centre_items).toBe("personal");
    expect(label.incidents_open).toBe("personal");
    expect(label.certificates_expiring).toBe("personal");
  });

  it("security and other incidents, and qualification items, are masked", () => {
    for (const k of ["accident", "guest", "food_safety", "security", "other"]) {
      expect(MASKED_INCIDENT_KINDS.has(k)).toBe(true);
    }
    expect(MASKED_INCIDENT_KINDS.has("maintenance")).toBe(false);
    expect(MASKED_ACTION_KINDS.has("qualification_missing")).toBe(true);
    expect(MASKED_ACTION_KINDS.has("qualification_expired")).toBe(true);
    expect(MASKED_ACTION_KINDS.has("new_starter_checkin")).toBe(true);
    expect(MASKED_ACTION_KINDS.has("starter_papers_unchecked")).toBe(true);
  });
});
