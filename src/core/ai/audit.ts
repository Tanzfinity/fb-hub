import "server-only";

import type { Supabase } from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import type { StatementLabel } from "./answer";
import { runSecret } from "./flags";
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
  /** This month's estimated live spend is below the business's budget. */
  budgetLeft: boolean;
  /** Budget and spend: only returned to assistant managers (null for anyone else). */
  monthlyBudgetPence: number | null;
  usedMillipence: number | null;
};

/** The per-run limit the database enforces on a recorded cost (20p). */
export const RUN_COST_LIMIT_MILLIPENCE = 20_000;

/** An audit write the server made was refused or failed. Never swallowed. */
export class AiAuditError extends Error {
  constructor(
    public readonly step: "tool_call" | "finish",
    public readonly code: string | null,
  ) {
    super(`ai audit ${step} failed`);
    this.name = "AiAuditError";
  }
}

/** Why a run could not start. `message` is written for the person (from the database). */
export class AiRunRefused extends Error {
  constructor(
    /** "proof": the database did not accept the server's proof for a live run (AIP01). */
    public readonly kind: "forbidden" | "limit" | "proof",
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
  /** Whether the database accepts the server's proof (for live calls outside a run: SOPs). */
  liveProofOk(): Promise<boolean>;
}

/** SQLSTATE the database raises when it does not accept the server's proof. */
const PROOF_REFUSED = "AIP01";

/** Keeps a recorded input small: the audit stores what was asked for, not bulk data. */
export function auditInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const text = JSON.stringify(input);
  return text.length <= 1500 ? (input as Record<string, unknown>) : { truncated: true };
}

/**
 * The database store. ai_run_begin returns a per-run key with the run id; the key stays in
 * this object (server memory) for the run and is never sent to the browser. The database
 * accepts tool calls and the closing of a run only with that key, so a person cannot write
 * into, or close, a run the server started.
 */
export function supabaseAuditStore(db: Supabase, organisationId: string): AiAuditStore {
  const keys = new Map<string, string>();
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
        budgetLeft: s.budget_left,
        monthlyBudgetPence: s.monthly_budget_pence,
        usedMillipence: s.used_millipence === null ? null : Number(s.used_millipence),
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
        // Only a live run needs the server's proof; it is never sent to the browser.
        p_server_proof: run.mode === "live" ? runSecret() : null,
      });
      if (error) {
        throw new AiRunRefused(
          error.code === PROOF_REFUSED ? "proof" : error.code === "42501" ? "forbidden" : "limit",
          error.message,
        );
      }
      const row = data?.[0];
      if (!row) throw new AiRunRefused("forbidden", "");
      keys.set(row.run_id, row.run_key);
      return row.run_id;
    },
    async liveProofOk() {
      const { data, error } = await db.rpc("ai_live_proof_ok", {
        p_organisation_id: organisationId,
        p_server_proof: runSecret(),
      });
      return !error && data === true;
    },
    async recordToolCall(runId, c) {
      // Sensitivity and access class come from the database's own tool list.
      const { error } = await db.rpc("ai_run_tool_call", {
        p_organisation_id: organisationId,
        p_run_id: runId,
        p_run_key: keys.get(runId) ?? "",
        p_seq: c.seq,
        p_tool: c.tool,
        p_status: c.status,
        p_reason: c.reason,
        p_input: c.input as Json,
        p_sources: c.sources as Json,
        p_duration_ms: c.durationMs,
      });
      if (error) throw new AiAuditError("tool_call", error.code ?? null);
    },
    async finishRun(runId, f) {
      const key = keys.get(runId) ?? "";
      keys.delete(runId);
      const { error } = await db.rpc("ai_run_finish", {
        p_organisation_id: organisationId,
        p_run_id: runId,
        p_run_key: key,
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
      if (error) throw new AiAuditError("finish", error.code ?? null);
    },
  };
}

/** Settings of the in-memory store (what the database holds for a business). */
export type MemorySettings = {
  paused: boolean;
  liveMode: boolean;
  monthlyBudgetPence: number;
  usedMillipence: number;
  /** Whether the stored proof hash matches the server's secret (default true). */
  proofOk?: boolean;
};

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
    public settings: MemorySettings = {
      paused: false,
      liveMode: false,
      monthlyBudgetPence: 500,
      usedMillipence: 0,
    },
    private readonly rateLimitPerHour = 30,
    /** Whether the caller is an assistant manager (sees budget and spend figures). */
    private readonly manager = true,
  ) {}

  async status(): Promise<CoreStatus> {
    const s = this.settings;
    return {
      paused: s.paused,
      liveMode: s.liveMode,
      budgetLeft: s.usedMillipence < s.monthlyBudgetPence * 1000,
      monthlyBudgetPence: this.manager ? s.monthlyBudgetPence : null,
      usedMillipence: this.manager ? s.usedMillipence : null,
    };
  }

  async beginRun(run: Parameters<AiAuditStore["beginRun"]>[0]) {
    if (run.level !== 1)
      throw new AiRunRefused("forbidden", "The assistant can only recommend for now.");
    const hourAgo = Date.now() - 3_600_000;
    const recent = [...this.runs.values()].filter((r) => r.startedAt > hourAgo).length;
    if (recent >= this.rateLimitPerHour) throw new AiRunRefused("limit", "rate limited");
    if (run.mode === "live") {
      if (this.settings.proofOk === false) throw new AiRunRefused("proof", "no proof");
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

  async liveProofOk() {
    return this.settings.proofOk !== false;
  }

  async recordToolCall(runId: string, call: ToolCallAudit) {
    const run = this.runs.get(runId);
    if (!run || run.closed) throw new AiAuditError("tool_call", "42501");
    const last = this.toolCalls.filter((c) => c.runId === runId).length;
    if (call.seq !== last + 1 || call.seq > 8) throw new AiAuditError("tool_call", "P0001");
    if (call.sensitivity === "hr_pay" || call.sensitivity === "health") {
      throw new AiAuditError("tool_call", "23514");
    }
    this.toolCalls.push({ runId, call });
  }

  async finishRun(runId: string, finish: RunFinish) {
    const run = this.runs.get(runId);
    if (!run || run.closed) throw new AiAuditError("finish", "42501");
    // As the database: the provider must match the run's mode. In tests the mock provider
    // stands in for the live one; a live run never closes as practice.
    if (
      (run.mode === "practice" && finish.provider === "anthropic") ||
      (run.mode === "live" && finish.provider === "practice")
    ) {
      throw new AiAuditError("finish", "P0001");
    }
    run.closed = true;
    // As the database: practice runs cost nothing; a recorded cost is capped per run.
    const cost =
      run.mode === "practice"
        ? 0
        : Math.min(Math.max(finish.costMillipence, 0), RUN_COST_LIMIT_MILLIPENCE);
    run.finish = { ...finish, costMillipence: cost };
    if (run.mode === "live") this.settings.usedMillipence += cost;
  }
}
