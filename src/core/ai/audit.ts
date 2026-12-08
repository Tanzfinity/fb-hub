import type { Supabase } from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import type { StatementLabel } from "./answer";
import type { ProviderId } from "./types";

/**
 * AI audit and usage accounting. Runs and tool calls are written only through the database
 * functions ai_run_begin / ai_run_tool_call / ai_run_finish (SECURITY DEFINER, caller
 * checked), which also enforce the per-person rate limit, the organisation's pause switch and
 * its monthly budget. Nothing here can write the tables directly: they have no write grants.
 */

export type RunKind = "copilot" | "briefing";
export type RunMode = "practice" | "live";
export type RunOutcome = "answered" | "partial" | "safety" | "refused" | "error";

export type ToolCallAudit = {
  seq: number;
  tool: string;
  status: "ok" | "not_permitted" | "invalid_input" | "error";
  reason: string | null;
  sensitivity: string | null;
  access: string | null;
  input: Record<string, unknown>;
  sources: unknown[];
  durationMs: number;
};

export type RunFinish = {
  outcome: RunOutcome;
  provider: ProviderId;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  costMillipence: number;
  fallback: boolean;
  guardRemoved: number;
  answer: { label: StatementLabel; sources: string[] }[];
};

export type CoreStatus = {
  paused: boolean;
  liveMode: boolean;
  monthlyBudgetPence: number;
  usedMillipence: number;
};

/** Why a run could not start. `message` is written for the person (from the database). */
export class AiRunRefused extends Error {
  constructor(
    public readonly kind: "forbidden" | "limit",
    message: string,
  ) {
    super(message);
    this.name = "AiRunRefused";
  }
}

export interface AiAuditStore {
  status(): Promise<CoreStatus>;
  beginRun(run: {
    kind: RunKind;
    mode: RunMode;
    locationId: string | null;
    question: string | null;
    level: number;
    requestId: string | null;
  }): Promise<string>;
  recordToolCall(runId: string, call: ToolCallAudit): Promise<void>;
  finishRun(runId: string, finish: RunFinish): Promise<void>;
}

/** Keeps a recorded input small: the audit stores what was asked for, not bulk data. */
export function auditInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const text = JSON.stringify(input);
  return text.length <= 1500 ? (input as Record<string, unknown>) : { truncated: true };
}

export function supabaseAuditStore(db: Supabase, organisationId: string): AiAuditStore {
  return {
    async status() {
      const { data, error } = await db.rpc("ai_core_status", {
        p_organisation_id: organisationId,
      });
      if (error || !data?.[0]) throw new AiRunRefused("forbidden", error?.message ?? "");
      const s = data[0];
      return {
        paused: s.paused,
        liveMode: s.live_mode,
        monthlyBudgetPence: s.monthly_budget_pence,
        usedMillipence: Number(s.used_millipence),
      };
    },
    async beginRun(run) {
      const { data, error } = await db.rpc("ai_run_begin", {
        p_organisation_id: organisationId,
        p_kind: run.kind,
        p_location_id: run.locationId,
        p_question: run.question,
        p_mode: run.mode,
        p_authority_level: run.level,
        p_request_id: run.requestId,
      });
      if (error) {
        throw new AiRunRefused(error.code === "42501" ? "forbidden" : "limit", error.message);
      }
      return data as string;
    },
    async recordToolCall(runId, c) {
      const { error } = await db.rpc("ai_run_tool_call", {
        p_organisation_id: organisationId,
        p_run_id: runId,
        p_seq: c.seq,
        p_tool: c.tool,
        p_status: c.status,
        p_reason: c.reason,
        p_sensitivity: c.sensitivity,
        p_access: c.access,
        p_input: c.input as Json,
        p_sources: c.sources as Json,
        p_duration_ms: c.durationMs,
      });
      if (error) throw new Error("ai_run_tool_call failed");
    },
    async finishRun(runId, f) {
      const { error } = await db.rpc("ai_run_finish", {
        p_organisation_id: organisationId,
        p_run_id: runId,
        p_outcome: f.outcome,
        p_provider: f.provider,
        p_model: f.model,
        p_input_tokens: f.inputTokens,
        p_output_tokens: f.outputTokens,
        p_cost_millipence: f.costMillipence,
        p_fallback: f.fallback,
        p_guard_removed: f.guardRemoved,
        p_answer: f.answer as Json,
      });
      if (error) throw new Error("ai_run_finish failed");
    },
  };
}

/**
 * An in-memory store with the same rules as the database functions (rate limit, pause,
 * budget, immutability once closed). Used by tests and the evaluation harness.
 */
export class MemoryAuditStore implements AiAuditStore {
  runs = new Map<
    string,
    { kind: RunKind; mode: RunMode; closed: boolean; startedAt: number; finish?: RunFinish }
  >();
  toolCalls: { runId: string; call: ToolCallAudit }[] = [];
  private n = 0;

  constructor(
    public settings: CoreStatus = {
      paused: false,
      liveMode: false,
      monthlyBudgetPence: 500,
      usedMillipence: 0,
    },
    private readonly rateLimitPerHour = 30,
  ) {}

  async status() {
    return { ...this.settings };
  }

  async beginRun(run: Parameters<AiAuditStore["beginRun"]>[0]) {
    if (run.level !== 1)
      throw new AiRunRefused("forbidden", "The assistant can only recommend for now.");
    const hourAgo = Date.now() - 3_600_000;
    const recent = [...this.runs.values()].filter((r) => r.startedAt > hourAgo).length;
    if (recent >= this.rateLimitPerHour) throw new AiRunRefused("limit", "rate limited");
    if (run.mode === "live") {
      if (!this.settings.liveMode) throw new AiRunRefused("limit", "live off");
      if (this.settings.paused) throw new AiRunRefused("limit", "paused");
      if (this.settings.usedMillipence >= this.settings.monthlyBudgetPence * 1000) {
        throw new AiRunRefused("limit", "budget");
      }
    }
    this.n += 1;
    const id = `run-${this.n}`;
    this.runs.set(id, { kind: run.kind, mode: run.mode, closed: false, startedAt: Date.now() });
    return id;
  }

  async recordToolCall(runId: string, call: ToolCallAudit) {
    const run = this.runs.get(runId);
    if (!run || run.closed) throw new Error("run closed");
    if (call.seq < 1 || call.seq > 8) throw new Error("seq out of range");
    if (call.sensitivity === "hr_pay" || call.sensitivity === "health") {
      throw new Error("forbidden sensitivity");
    }
    this.toolCalls.push({ runId, call });
  }

  async finishRun(runId: string, finish: RunFinish) {
    const run = this.runs.get(runId);
    if (!run || run.closed) throw new Error("run closed");
    run.closed = true;
    run.finish = finish;
    if (run.mode === "live") this.settings.usedMillipence += finish.costMillipence;
  }
}
