import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Supabase } from "@/core/server-action";
import { createLogger } from "@/lib/log/logger";
import { MemoryAuditStore, supabaseAuditStore, type CoreStatus } from "./audit";
import { askManagerCopilot, type CopilotDeps } from "./copilot";
import { decideLive } from "./gate";
import { fakeDb, PACK, PERSONAS, translator } from "./eval/harness";
import { mock, MockProvider } from "./providers/mock";
import { copilotRegistry } from "./tools/operational";

/** Third review: R1 (a missing or wrong stored proof means practice) and R3 (SOP proof). */

function allOn() {
  vi.stubEnv("AI_CORE_KILL_SWITCH", "");
  vi.stubEnv("AI_CORE_LIVE", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("AI_CORE_RUN_SECRET", "test-run-secret-not-real-0123456789");
}

const ok: CoreStatus = {
  paused: false,
  liveMode: true,
  budgetLeft: true,
  monthlyBudgetPence: 500,
  usedMillipence: 0,
};

describe("The database refuses the server's proof (R1)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("the Copilot answers in practice mode, logs it, and never calls the provider", async () => {
    allOn();
    const lines: Record<string, unknown>[] = [];
    const log = createLogger({ level: "debug", sink: (_l, line) => lines.push(JSON.parse(line)) });
    const audit = new MemoryAuditStore({
      paused: false,
      liveMode: true,
      monthlyBudgetPence: 500,
      usedMillipence: 0,
      proofOk: false,
    });
    const provider = new MockProvider([mock.answer([{ text: "x", label: "unknown" }])]);
    const scope = PERSONAS.owner;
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
      log,
    };
    const r = await askManagerCopilot(deps, "What needs my attention?");
    expect(r.outcome).not.toBe("refused");
    expect(r.refusal).toBeNull();
    expect(r.mode).toBe("practice");
    expect(r.fallback).toBe(true);
    expect(provider.requests).toHaveLength(0);
    expect([...audit.runs.values()].map((x) => x.mode)).toEqual(["practice"]);
    expect(lines.filter((l) => l.msg === "ai.live_proof_refused")).toHaveLength(1);
  });

  it("the database store reads the proof refusal (AIP01) as its own kind", async () => {
    const db = {
      rpc: async () => ({
        data: null,
        error: { code: "AIP01", message: "Live answers can only be started by the server." },
      }),
    } as unknown as Supabase;
    await expect(
      supabaseAuditStore(db, "org").beginRun({
        kind: "copilot",
        mode: "live",
        locationId: null,
        question: "q?",
        level: 1,
        requestId: null,
      }),
    ).rejects.toMatchObject({ name: "AiRunRefused", kind: "proof" });
  });
});

describe("Live SOP answers need the stored proof too (R3)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("practice mode when the database does not accept the proof", async () => {
    allOn();
    expect(
      await decideLive(async () => ok, {
        question: "How do I wash my hands?",
        proof: async () => false,
      }),
    ).toEqual({ live: false, reason: "proof" });
  });

  it("practice mode when the proof check fails", async () => {
    allOn();
    expect(
      await decideLive(async () => ok, {
        question: "How do I wash my hands?",
        proof: async () => {
          throw new Error("down");
        },
      }),
    ).toEqual({ live: false, reason: "proof" });
  });

  it("live when the proof is accepted", async () => {
    allOn();
    expect(
      (
        await decideLive(async () => ok, {
          question: "How do I wash my hands?",
          proof: async () => true,
        })
      ).live,
    ).toBe(true);
  });

  it("the database store asks ai_live_proof_ok with the server's secret", async () => {
    allOn();
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const db = {
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return { data: true, error: null };
      },
    } as unknown as Supabase;
    expect(await supabaseAuditStore(db, "org").liveProofOk()).toBe(true);
    expect(calls).toEqual([
      {
        name: "ai_live_proof_ok",
        args: { p_organisation_id: "org", p_server_proof: "test-run-secret-not-real-0123456789" },
      },
    ]);
  });
});
