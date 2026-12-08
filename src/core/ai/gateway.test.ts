import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { guardStatements, parseModelAnswer } from "./answer";
import { MemoryAuditStore } from "./audit";
import { askManagerCopilot, type CopilotDeps } from "./copilot";
import { effectiveLevel, killSwitchOn, levelForAutomation, liveAvailable } from "./flags";
import { AiGateway, estimateInputTokens } from "./gateway";
import { estimateCostMillipence, knownModelIds, MODELS, ROUTING, tierFor } from "./models";
import { mock, MockProvider } from "./providers/mock";
import { copilotRegistry } from "./tools/operational";
import { AiProviderError, TASK_CLASSES, type AiProvider } from "./types";
import { fakeDb, PACK, PERSONAS, translator } from "./eval/harness";

const req = { system: "s", messages: [], tools: [], maxTokens: 100 };
const noSleep = { sleep: async () => {} };

describe("Gateway", () => {
  it("retries a transient failure, then succeeds and meters usage and cost", async () => {
    const p = new MockProvider([{ fail: "unavailable" }, mock.text("ok")]);
    const g = new AiGateway(p, noSleep);
    const r = await g.generate("copilot", req);
    expect(r.content[0]).toEqual({ type: "text", text: "ok" });
    expect(p.requests).toHaveLength(2);
    expect(p.requests[0].model).toBe(MODELS[ROUTING.copilot].id);
    expect(g.usage).toMatchObject({ inputTokens: 100, outputTokens: 10, calls: 1 });
    expect(g.usage.costMillipence).toBeGreaterThan(0);
  });

  it("does not retry a non-transient failure", async () => {
    const p = new MockProvider([{ fail: "invalid_request" }, mock.text("never")]);
    await expect(new AiGateway(p, noSleep).generate("copilot", req)).rejects.toMatchObject({
      kind: "invalid_request",
    });
    expect(p.requests).toHaveLength(1);
  });

  it("times out a slow provider and aborts it", async () => {
    let aborted = false;
    const slow: AiProvider = {
      id: "mock",
      deterministic: false,
      generate: (r) =>
        new Promise((_, reject) => {
          r.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new AiProviderError("aborted"));
          });
        }),
    };
    await expect(
      new AiGateway(slow, { ...noSleep, timeoutMs: 5, maxAttempts: 1 }).generate("copilot", req),
    ).rejects.toMatchObject({ kind: "timeout" });
    expect(aborted).toBe(true);
  });

  it("treats a model refusal as a failure (so the Copilot falls back)", async () => {
    const p = new MockProvider([{ ...mock.text("no"), stopReason: "refusal" }]);
    await expect(new AiGateway(p, noSleep).generate("copilot", req)).rejects.toMatchObject({
      kind: "refused",
    });
  });

  it("stops a run at its cost cap and at the month's remaining budget", async () => {
    const big = { ...mock.text("x"), usage: { inputTokens: 1_000_000, outputTokens: 0 } };
    const g = new AiGateway(new MockProvider([big, big]), {
      ...noSleep,
      runCostCapMillipence: 1000,
    });
    await g.generate("copilot", req);
    await expect(g.generate("copilot", req)).rejects.toMatchObject({ kind: "budget_exhausted" });
    const g2 = new AiGateway(new MockProvider([big]), {
      ...noSleep,
      monthlyRemainingMillipence: 0,
    });
    await expect(g2.generate("copilot", req)).rejects.toMatchObject({ kind: "budget_exhausted" });
  });

  it("refuses a call whose most possible cost would pass the cap (review M6)", async () => {
    const p = new MockProvider([mock.text("never")]);
    // 100,000 output tokens on the mid tier could cost about 80p; the cap is 20p.
    const g = new AiGateway(p, noSleep);
    await expect(g.generate("copilot", { ...req, maxTokens: 100_000 })).rejects.toMatchObject({
      kind: "budget_exhausted",
    });
    expect(p.requests).toHaveLength(0);
  });

  it("meters an attempt that timed out at its most possible cost (review M6)", async () => {
    const slow: AiProvider = {
      id: "mock",
      deterministic: false,
      generate: (r) =>
        new Promise((_, reject) =>
          r.signal?.addEventListener("abort", () => reject(new AiProviderError("aborted"))),
        ),
    };
    const g = new AiGateway(slow, { ...noSleep, timeoutMs: 5, maxAttempts: 2 });
    await expect(g.generate("copilot", req)).rejects.toMatchObject({ kind: "timeout" });
    const one = estimateCostMillipence(MODELS[ROUTING.copilot], {
      inputTokens: estimateInputTokens(req),
      outputTokens: req.maxTokens,
    });
    expect(g.usage).toMatchObject({ timedOut: 2, calls: 2, costMillipence: 2 * one });
  });
});

describe("Model routing and cost", () => {
  it("routes every task class to a configured model", () => {
    for (const c of TASK_CLASSES) expect(MODELS[tierFor(c)].id).toBeTruthy();
    expect(new Set(knownModelIds()).size).toBe(3);
  });

  it("estimates cost in millipence, rounding up", () => {
    // 1M input tokens on the small tier: 0.1 USD → 8p at the configured rate.
    expect(estimateCostMillipence(MODELS.small, { inputTokens: 1_000_000, outputTokens: 0 })).toBe(
      8000,
    );
    expect(estimateCostMillipence(MODELS.small, { inputTokens: 1, outputTokens: 0 })).toBe(1);
  });
});

describe("Flags", () => {
  it("live use needs the flag, the key and the run secret, and the kill switch beats all", () => {
    const secret = "s".repeat(32);
    expect(liveAvailable({})).toBe(false);
    expect(liveAvailable({ AI_CORE_LIVE: "1" })).toBe(false);
    expect(liveAvailable({ ANTHROPIC_API_KEY: "x" })).toBe(false);
    expect(liveAvailable({ AI_CORE_LIVE: "1", ANTHROPIC_API_KEY: "x" })).toBe(false);
    expect(
      liveAvailable({ AI_CORE_LIVE: "1", ANTHROPIC_API_KEY: "x", AI_CORE_RUN_SECRET: "short" }),
    ).toBe(false);
    expect(
      liveAvailable({ AI_CORE_LIVE: "1", ANTHROPIC_API_KEY: "x", AI_CORE_RUN_SECRET: secret }),
    ).toBe(true);
    expect(
      liveAvailable({
        AI_CORE_LIVE: "1",
        ANTHROPIC_API_KEY: "x",
        AI_CORE_RUN_SECRET: secret,
        AI_CORE_KILL_SWITCH: "1",
      }),
    ).toBe(false);
    expect(killSwitchOn({ AI_CORE_KILL_SWITCH: "1" })).toBe(true);
  });

  it("only Level 1 is active, whatever the automation setting", () => {
    expect(levelForAutomation("routine")).toBe(3);
    expect(effectiveLevel(levelForAutomation("routine"))).toBe(1);
    expect(effectiveLevel(levelForAutomation("draft"))).toBe(1);
  });
});

describe("Faithfulness guard", () => {
  it("removes untraced figures, downgrades uncited facts and drops unknown source ids", () => {
    const g = guardStatements(
      [
        { text: "There are 4 approvals.", label: "verified", sources: ["S1", "S9"] },
        { text: "Labour is 12 hours over.", label: "calculated", sources: ["S1"] },
        { text: "Things look busy.", label: "verified", sources: [] },
        { text: "Review approvals.", label: "recommendation", sources: [] },
      ],
      {
        sources: new Map([["S1", { approvals_waiting: 4 }]]),
        question: "Anything waiting?",
        today: "2026-12-08",
      },
    );
    expect(g.statements).toEqual([
      { text: "There are 4 approvals.", label: "verified", sources: ["S1"] },
      { text: "Things look busy.", label: "unknown", sources: [] },
      { text: "Review approvals.", label: "recommendation", sources: [] },
    ]);
    expect(g).toMatchObject({ removedUntraced: 1, downgraded: 1 });
  });

  it("parses only valid answers", () => {
    expect(parseModelAnswer("nonsense")).toBeNull();
    expect(parseModelAnswer('{"statements":[]}')).toBeNull();
    expect(parseModelAnswer('Here: {"statements":[{"text":"a","label":"unknown"}]}')).toEqual([
      { text: "a", label: "unknown", sources: [] },
    ]);
  });
});

function copilotDeps(provider: AiProvider | null, audit = new MemoryAuditStore()) {
  const scope = PERSONAS.owner;
  audit.settings.liveMode = true;
  const d: CopilotDeps = {
    scope,
    db: fakeDb(scope).db,
    t: translator(),
    audit,
    registry: copilotRegistry(),
    pack: PACK,
    requestedLevel: 1,
    liveAvailable: true,
    liveProvider: provider ? () => provider : undefined,
    gateway: noSleep,
  };
  return { d, audit };
}

describe("Copilot fallback to practice mode", () => {
  it("answers live when everything works, with usage and cost recorded", async () => {
    const p = new MockProvider([
      mock.toolCalls([{ name: "approvals_waiting" }]),
      mock.answer([{ text: "4 requests are waiting.", label: "verified", sources: ["S1"] }]),
    ]);
    const { d, audit } = copilotDeps(p);
    const r = await askManagerCopilot(d, "approvals?");
    expect(r).toMatchObject({
      mode: "live",
      provider: "mock",
      fallback: false,
      outcome: "answered",
    });
    const run = [...audit.runs.values()][0];
    expect(run.finish).toMatchObject({ provider: "mock", fallback: false });
    expect(run.finish!.costMillipence).toBeGreaterThan(0);
    expect(run.finish!.inputTokens).toBe(2500);
  });

  it.each(["unavailable", "timeout", "rate_limited", "refused", "not_configured"] as const)(
    "falls back when the provider fails (%s)",
    async (kind) => {
      const p = new MockProvider([{ fail: kind }]);
      const { d } = copilotDeps(p);
      const r = await askManagerCopilot(d, "What approvals are waiting?");
      expect(r).toMatchObject({ provider: "practice", fallback: true });
      expect(r.statements.map((s) => s.text).join(" ")).toMatch(/4 requests/);
    },
  );

  it("falls back when the model's answer cannot be read, reusing tool results", async () => {
    const p = new MockProvider([
      mock.toolCalls([{ name: "approvals_waiting" }]),
      mock.text("I think about seven?"),
    ]);
    const { d, audit } = copilotDeps(p);
    const r = await askManagerCopilot(d, "What approvals are waiting?");
    expect(r).toMatchObject({ provider: "practice", fallback: true });
    // approvals_waiting was read once, not twice.
    expect(audit.toolCalls.filter((c) => c.call.tool === "approvals_waiting")).toHaveLength(1);
  });

  it("never calls the live provider when live use is not available (kill switch or no key)", async () => {
    const factory = vi.fn();
    const { d } = copilotDeps(null);
    const r = await askManagerCopilot(
      { ...d, liveAvailable: false, liveProvider: factory },
      "approvals?",
    );
    expect(factory).not.toHaveBeenCalled();
    expect(r).toMatchObject({ mode: "practice", provider: "practice" });
  });

  it("uses practice mode when the business is paused or out of budget", async () => {
    for (const settings of [{ paused: true }, { usedMillipence: 500_000 }]) {
      const factory = vi.fn();
      const audit = new MemoryAuditStore();
      Object.assign(audit.settings, settings);
      const { d } = copilotDeps(null, audit);
      const r = await askManagerCopilot({ ...d, liveProvider: factory }, "approvals?");
      expect(factory).not.toHaveBeenCalled();
      expect(r.mode).toBe("practice");
    }
  });

  it("reports the rate limit instead of answering", async () => {
    const audit = new MemoryAuditStore(undefined, 0);
    const { d } = copilotDeps(null, audit);
    const r = await askManagerCopilot(d, "approvals?");
    expect(r).toMatchObject({ outcome: "refused", statements: [] });
    expect(r.refusal).toBeTruthy();
  });

  it("closes every run in the audit, even when tools fail", async () => {
    const scope = PERSONAS.owner;
    const audit = new MemoryAuditStore();
    const r = await askManagerCopilot(
      {
        ...copilotDeps(null, audit).d,
        liveAvailable: false,
        db: fakeDb(scope, { failRpc: { approvals_count: { code: "57014", message: "x" } } }).db,
      },
      "approvals?",
    );
    expect(r.outcome).toBe("partial");
    expect([...audit.runs.values()].every((x) => x.closed)).toBe(true);
  });
});
