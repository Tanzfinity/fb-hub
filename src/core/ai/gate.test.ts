import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createLogger } from "@/lib/log/logger";
import { MemoryAuditStore, type CoreStatus } from "./audit";
import { askManagerCopilot, type CopilotDeps } from "./copilot";
import { decideLive } from "./gate";
import { mock, MockProvider } from "./providers/mock";
import { anthropicClient } from "./providers/anthropic";
import { copilotRegistry, OPERATIONAL_TOOLS } from "./tools/operational";
import { isProtectedTopic } from "./topics";
import { fakeDb, PACK, PERSONAS, translator } from "./eval/harness";

const ok: CoreStatus = {
  paused: false,
  liveMode: true,
  budgetLeft: true,
  monthlyBudgetPence: 500,
  usedMillipence: 0,
};
const status =
  (s: Partial<CoreStatus> = {}) =>
  async () => ({ ...ok, ...s });

/** Every global switch on, with a dummy key that is never used for a request. */
function allOn() {
  vi.stubEnv("AI_CORE_KILL_SWITCH", "");
  vi.stubEnv("AI_CORE_LIVE", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("AI_CORE_RUN_SECRET", "test-run-secret-not-real-0123456789");
}

describe("The one live gate (review I2)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("allows live only when every switch is on", async () => {
    allOn();
    expect(await decideLive(status())).toEqual({ live: true, remainingMillipence: 500_000 });
  });

  it.each([
    ["the kill switch is on", () => vi.stubEnv("AI_CORE_KILL_SWITCH", "1"), "flags"],
    ["the AI_CORE_LIVE flag is off", () => vi.stubEnv("AI_CORE_LIVE", ""), "flags"],
    ["there is no key", () => vi.stubEnv("ANTHROPIC_API_KEY", ""), "flags"],
  ])("blocks live when %s", async (_name, flip, reason) => {
    allOn();
    flip();
    expect(await decideLive(status())).toEqual({ live: false, reason });
  });

  it.each([
    ["the business is in practice mode", { liveMode: false }, "not_live"],
    ["the business is paused", { paused: true }, "paused"],
    ["the budget is used", { budgetLeft: false }, "budget"],
  ] as const)("blocks live when %s", async (_name, s, reason) => {
    allOn();
    expect(await decideLive(status(s))).toEqual({ live: false, reason });
  });

  it("blocks live when the status cannot be read", async () => {
    allOn();
    const failing = async (): Promise<CoreStatus> => {
      throw new Error("down");
    };
    expect(await decideLive(failing)).toEqual({ live: false, reason: "status_unavailable" });
  });

  it("works for someone who may not see the budget figures", async () => {
    allOn();
    const d = await decideLive(status({ monthlyBudgetPence: null, usedMillipence: null }));
    expect(d.live).toBe(true);
  });

  it("the provider client refuses without the global switches, whoever calls it", () => {
    for (const flip of [
      () => vi.stubEnv("AI_CORE_KILL_SWITCH", "1"),
      () => vi.stubEnv("AI_CORE_LIVE", ""),
      () => vi.stubEnv("ANTHROPIC_API_KEY", ""),
    ]) {
      allOn();
      flip();
      expect(() => anthropicClient()).toThrow(expect.objectContaining({ kind: "not_configured" }));
    }
  });
});

describe("Protected topics (review M9)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    "What is Sam's hourly pay rate?",
    "Is Jane off sick again?",
    "Any health problems in the team?",
    "Show me the disciplinary notes",
  ])("protects %s", (q) => expect(isProtectedTopic(q)).toBe(true));

  it.each([
    "When is the next health inspection?",
    "Is the environmental health visit this week?",
    "Any health and safety checks overdue?",
    "What did the health officer say?",
  ])("does not protect %s", (q) => expect(isProtectedTopic(q)).toBe(false));

  it("a protected question never reaches a live provider", async () => {
    allOn();
    expect(await decideLive(status(), { question: "Is Jane off sick again?" })).toEqual({
      live: false,
      reason: "protected_topic",
    });
    const provider = new MockProvider([mock.answer([{ text: "x", label: "unknown" }])]);
    const scope = PERSONAS.owner;
    const audit = new MemoryAuditStore({
      paused: false,
      liveMode: true,
      monthlyBudgetPence: 500,
      usedMillipence: 0,
    });
    const deps: CopilotDeps = {
      scope,
      db: fakeDb(scope).db,
      t: translator(),
      audit,
      registry: copilotRegistry(),
      pack: PACK,
      requestedLevel: 1,
      liveAvailable: true,
      liveProvider: () => provider,
    };
    const r = await askManagerCopilot(deps, "Is Jane off sick again?");
    expect(provider.requests).toHaveLength(0);
    expect(r.mode).toBe("practice");
    expect(r.statements.map((s) => s.text).join(" ")).toMatch(/never available/);
  });
});

describe("Server-only audit writes (review I1)", () => {
  it("the database's tool list matches the code's registry", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20261209200500_ai_core_server_writes.sql"),
      "utf8",
    );
    const tools = new Map(
      [...sql.matchAll(/\('([a-z_]+)', '(operational|personal)', '(read|write)'\)/g)].map((m) => [
        m[1],
        { sensitivity: m[2], access: m[3] },
      ]),
    );
    // Later changes to the list (second review, N4).
    const later = readFileSync(
      join(process.cwd(), "supabase/migrations/20261209200900_ai_core_personal_tools.sql"),
      "utf8",
    );
    for (const m of later.matchAll(
      /set sensitivity = '(operational|personal)'\s+where name in \(([^)]*)\)/g,
    )) {
      for (const name of m[2].match(/[a-z_]+/g) ?? []) tools.get(name)!.sensitivity = m[1];
    }
    // Tools added by later features, as (name, sensitivity, access, permission, level).
    for (const file of [
      "20261213001300_fs_haccp_attention.sql",
      "20261213001500_ai_readiness_tools.sql",
      "20261213003900_reg_ai_analysis.sql",
    ]) {
      const added = readFileSync(join(process.cwd(), "supabase/migrations", file), "utf8");
      for (const m of added.matchAll(
        /\('([a-z_]+)', '(operational|personal)', '(read|write)', '[a-z_.]+', '[a-z]+'\)/g,
      )) {
        tools.set(m[1], { sensitivity: m[2], access: m[3] });
      }
    }
    const seeded = [...tools].map(([n, t]) => `${n}:${t.sensitivity}:${t.access}`).sort();
    const code = OPERATIONAL_TOOLS.map((t) => `${t.name}:${t.sensitivity}:${t.access}`).sort();
    expect(seeded).toEqual(code);
  });

  it("a failed close is logged with readable usage and thrown, never swallowed", async () => {
    const lines: Record<string, unknown>[] = [];
    const log = createLogger({ level: "debug", sink: (_l, line) => lines.push(JSON.parse(line)) });
    const scope = PERSONAS.owner;
    const audit = new MemoryAuditStore();
    audit.finishRun = async () => {
      throw new Error("refused");
    };
    const deps: CopilotDeps = {
      scope,
      db: fakeDb(scope).db,
      t: translator(),
      audit,
      registry: copilotRegistry(),
      pack: PACK,
      requestedLevel: 1,
      liveAvailable: false,
      log,
    };
    await expect(askManagerCopilot(deps, "What approvals are waiting?")).rejects.toThrow("refused");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "error",
      msg: "ai.run_finish_failed",
      usage: { input: 0, output: 0, costMillipence: 0 },
    });
  });
});

describe("Logger and AI usage fields (review M8)", () => {
  it("usage counts are not redacted", () => {
    const lines: Record<string, unknown>[] = [];
    const log = createLogger({ level: "debug", sink: (_l, line) => lines.push(JSON.parse(line)) });
    log.info("ai.run", { usage: { input: 1200, output: 300, costMillipence: 450 } });
    expect(lines[0].usage).toEqual({ input: 1200, output: 300, costMillipence: 450 });
  });
});
