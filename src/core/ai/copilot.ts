import type { Supabase, Translate } from "@/core/server-action";
import type { Logger } from "@/lib/log/logger";
import { guardStatements, type Statement } from "./answer";
import {
  AiRunRefused,
  type AiAuditStore,
  type RunFinish,
  type RunMode,
  type RunOutcome,
} from "./audit";
import { composeStatements, type ToolPayload } from "./compose";
import { effectiveLevel, type AuthorityLevel } from "./flags";
import { decideLive, type LiveDecision } from "./gate";
import { AiGateway, type GatewayOptions } from "./gateway";
import {
  orchestrate,
  ToolExecutor,
  UnparseableAnswer,
  type ContextPack,
  type OrchestratorResult,
} from "./orchestrator";
import { PracticeProvider } from "./providers/practice";
import { permittedTools } from "./tools/policy";
import type { SourceRef, ToolRegistry, ToolScope } from "./tools/registry";
import { AiProviderError, type AiProvider, type ProviderId } from "./types";

/**
 * The Manager Copilot service (Level 1, Recommend) and the daily operational briefing, both
 * on the AI Core: context pack → permitted tools → bounded tool loop → guarded, labelled and
 * cited statements → audit. Any failure of a live model (error, timeout, refusal, budget,
 * unreadable answer) falls back to practice mode, which reuses the tool results already read.
 */

export type CopilotDeps = {
  scope: ToolScope;
  db: Supabase;
  /** Translator for the aiCore namespace. */
  t: Translate;
  audit: AiAuditStore;
  registry: ToolRegistry;
  pack: ContextPack;
  /** The organisation's assistant automation setting, as an authority level. */
  requestedLevel: AuthorityLevel;
  /** Factory for the live provider; only called when live use is allowed. */
  liveProvider?: () => AiProvider;
  /** Test hook: overrides the global flags check. */
  liveAvailable?: boolean;
  /**
   * The live gate's decision, when the caller has already made it (so the request log and
   * the run agree). Otherwise the Copilot asks the gate itself.
   */
  decision?: LiveDecision;
  gateway?: Partial<GatewayOptions>;
  /** Structured logger (the request's); failures are logged here, never swallowed. */
  log?: Pick<Logger, "error">;
};

/** What a live model used in a run, for the assistant's request log. */
export type CopilotUsage = { model: string; inputTokens: number; outputTokens: number };

export type CopilotResult = {
  outcome: RunOutcome;
  mode: RunMode;
  provider: ProviderId;
  fallback: boolean;
  statements: Statement[];
  sources: SourceRef[];
  toolsUsed: string[];
  /** The tool results as given to the model (for follow-up suggestions in the assistant). */
  payloads: ToolPayload[];
  runId: string | null;
  /** Shown instead of an answer when the run could not start. */
  refusal: string | null;
  /** Live model use (null when no live model answered). */
  usage: CopilotUsage | null;
};

const LIMIT_TO_TOOLS = (r: OrchestratorResult, toolStatuses: string[]): RunOutcome =>
  r.removedUntraced > 0 || toolStatuses.some((s) => s !== "ok") ? "partial" : "answered";

const noLog: Pick<Logger, "error"> = { error: () => {} };

/** Every live call goes through the one gate (./gate.ts). */
export async function copilotDecision(deps: CopilotDeps, question: string): Promise<LiveDecision> {
  if (deps.decision) return deps.decision;
  return decideLive(() => deps.audit.status(), { question, flags: deps.liveAvailable });
}

async function chooseMode(
  deps: CopilotDeps,
  question: string,
): Promise<{ mode: RunMode; remaining: number }> {
  if (!deps.liveProvider) return { mode: "practice", remaining: 0 };
  const d = await copilotDecision(deps, question);
  return d.live
    ? { mode: "live", remaining: d.remainingMillipence }
    : { mode: "practice", remaining: 0 };
}

/**
 * Closes the run. A failure is logged and thrown, never swallowed: an answer whose cost and
 * audit could not be recorded is not shown.
 */
async function finish(deps: CopilotDeps, runId: string, f: RunFinish) {
  try {
    await deps.audit.finishRun(runId, f);
  } catch (e) {
    (deps.log ?? noLog).error("ai.run_finish_failed", {
      runId,
      outcome: f.outcome,
      provider: f.provider,
      usage: { input: f.inputTokens, output: f.outputTokens, costMillipence: f.costMillipence },
      error: (e as Error)?.name,
    });
    throw e;
  }
}

async function begin(
  deps: CopilotDeps,
  kind: "copilot" | "briefing",
  question: string | null,
  mode: RunMode,
  level: AuthorityLevel,
  requestId: string | null,
): Promise<{ runId: string; mode: RunMode }> {
  const run = {
    kind,
    question,
    level,
    requestId,
    locationId: deps.scope.locationId,
  };
  try {
    return { runId: await deps.audit.beginRun({ ...run, mode }), mode };
  } catch (e) {
    // A live run refused for budget or pause, or because the database does not accept the
    // server's proof (an activation slip or a rotation half done), still gets a practice answer.
    if (
      mode === "live" &&
      e instanceof AiRunRefused &&
      (e.kind === "limit" || e.kind === "proof")
    ) {
      if (e.kind === "proof") (deps.log ?? noLog).error("ai.live_proof_refused", { kind });
      return { runId: await deps.audit.beginRun({ ...run, mode: "practice" }), mode: "practice" };
    }
    throw e;
  }
}

function refused(e: AiRunRefused, mode: RunMode): CopilotResult {
  return {
    outcome: "refused",
    mode,
    provider: "practice",
    fallback: false,
    statements: [],
    sources: [],
    toolsUsed: [],
    payloads: [],
    runId: null,
    refusal: e.message,
    usage: null,
  };
}

/** Answers a manager's question. The caller has already stopped allergen-safety questions. */
export async function askManagerCopilot(
  deps: CopilotDeps,
  question: string,
  options: { requestId?: string | null } = {},
): Promise<CopilotResult> {
  const level = effectiveLevel(deps.requestedLevel);
  const chosen = await chooseMode(deps, question);
  let runId: string;
  let mode: RunMode;
  try {
    ({ runId, mode } = await begin(
      deps,
      "copilot",
      question,
      chosen.mode,
      level,
      options.requestId ?? null,
    ));
  } catch (e) {
    if (e instanceof AiRunRefused) return refused(e, chosen.mode);
    throw e;
  }

  const executor = new ToolExecutor(
    { scope: deps.scope, db: deps.db },
    deps.registry,
    level,
    { store: deps.audit, runId },
    deps.log,
  );
  const practice = new AiGateway(new PracticeProvider(deps.t, deps.scope.today, question));
  let gateway = practice;
  let fallback = mode === "practice" && chosen.mode === "live";
  let result: OrchestratorResult;
  let outcome: RunOutcome = "answered";

  try {
    if (mode === "live" && deps.liveProvider) {
      gateway = new AiGateway(deps.liveProvider(), {
        ...deps.gateway,
        monthlyRemainingMillipence: chosen.remaining,
      });
      try {
        result = await orchestrate(gateway, executor, question, deps.pack);
      } catch (e) {
        if (!(e instanceof AiProviderError || e instanceof UnparseableAnswer)) throw e;
        fallback = true;
        result = await orchestrate(practice, executor, question, deps.pack);
      }
    } else {
      result = await orchestrate(practice, executor, question, deps.pack);
    }
    outcome = LIMIT_TO_TOOLS(
      result,
      executor.records.map((r) => r.result.status),
    );
  } catch (e) {
    (deps.log ?? noLog).error("ai.copilot_run_failed", { runId, error: (e as Error)?.name });
    result = {
      statements: [{ text: deps.t("statements.error"), label: "unknown", sources: [] }],
      removedUntraced: 0,
      downgraded: 0,
      providerTurns: 0,
    };
    outcome = "error";
  }
  // A tool call that could not be audited fails the run (its result was withheld).
  if (executor.auditFailed) outcome = "error";

  const statements = [...result.statements];
  if (result.removedUntraced > 0) {
    statements.push({ text: deps.t("statements.removed"), label: "unknown", sources: [] });
  }
  const live = gateway !== practice;
  await finish(deps, runId, {
    outcome,
    // A live run is recorded as its live provider (fallback says the answer came from
    // practice); the database refuses a live run closed as practice.
    provider: mode === "live" ? (live ? gateway.provider.id : "anthropic") : "practice",
    model: live ? gateway.lastModel : null,
    inputTokens: live ? gateway.usage.inputTokens : 0,
    outputTokens: live ? gateway.usage.outputTokens : 0,
    costMillipence: live ? gateway.usage.costMillipence : 0,
    fallback,
    guardRemoved: result.removedUntraced,
    answer: statements.map((s) => ({ label: s.label, sources: s.sources })),
  });

  return {
    outcome,
    mode,
    provider: fallback || !live ? "practice" : gateway.provider.id,
    fallback,
    statements,
    sources: executor.sources(),
    toolsUsed: executor.records.map((r) => r.tool),
    payloads: executor.payloads(),
    runId,
    refusal: null,
    usage:
      live && gateway.lastModel
        ? {
            model: gateway.lastModel,
            inputTokens: gateway.usage.inputTokens,
            outputTokens: gateway.usage.outputTokens,
          }
        : null,
  };
}

/** The tools the daily briefing reads, in the order it reports them. */
export const BRIEFING_TOOLS = [
  "action_centre_items",
  "approvals_waiting",
  "checklists_today",
  "food_safety_today",
  "incidents_open",
  "maintenance_open_jobs",
  "labour_summary",
  "certificates_expiring",
] as const;

/**
 * The daily operational briefing: every briefing tool this person may use, read through the
 * same policy and audit, composed deterministically (no model call, so no cost).
 */
export async function dailyBriefing(deps: CopilotDeps): Promise<CopilotResult> {
  const level = effectiveLevel(deps.requestedLevel);
  let runId: string;
  try {
    ({ runId } = await begin(deps, "briefing", null, "practice", level, null));
  } catch (e) {
    if (e instanceof AiRunRefused) return refused(e, "practice");
    throw e;
  }
  const executor = new ToolExecutor(
    { scope: deps.scope, db: deps.db },
    deps.registry,
    level,
    { store: deps.audit, runId },
    deps.log,
  );
  const allowed = new Set(permittedTools(deps.registry, deps.scope, level).map((t) => t.name));
  let statements: Statement[];
  let outcome: RunOutcome = "answered";
  let removed = 0;
  try {
    const payloads = [];
    for (const name of BRIEFING_TOOLS) {
      if (!allowed.has(name)) continue;
      const input =
        name === "labour_summary" ? { from: deps.scope.today, to: deps.scope.today } : {};
      payloads.push(await executor.call(name, input));
    }
    const guarded = guardStatements(composeStatements(deps.t, payloads), executor.guardContext(""));
    statements = guarded.statements;
    removed = guarded.removedUntraced;
    if (removed) {
      statements.push({ text: deps.t("statements.removed"), label: "unknown", sources: [] });
    }
    if (removed || payloads.some((p) => p.status !== "ok")) outcome = "partial";
  } catch (e) {
    (deps.log ?? noLog).error("ai.briefing_failed", { runId, error: (e as Error)?.name });
    statements = [{ text: deps.t("statements.error"), label: "unknown", sources: [] }];
    outcome = "error";
  }
  if (executor.auditFailed) outcome = "error";
  await finish(deps, runId, {
    outcome,
    provider: "practice",
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    costMillipence: 0,
    fallback: false,
    guardRemoved: removed,
    answer: statements.map((s) => ({ label: s.label, sources: s.sources })),
  });
  return {
    outcome,
    mode: "practice",
    provider: "practice",
    fallback: false,
    statements,
    sources: executor.sources(),
    toolsUsed: executor.records.map((r) => r.tool),
    payloads: executor.payloads(),
    runId,
    refusal: null,
    usage: null,
  };
}
