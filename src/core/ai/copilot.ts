import type { Supabase, Translate } from "@/core/server-action";
import { guardStatements, type Statement } from "./answer";
import { AiRunRefused, type AiAuditStore, type RunMode, type RunOutcome } from "./audit";
import { composeStatements, type ToolPayload } from "./compose";
import { effectiveLevel, liveAvailable, type AuthorityLevel } from "./flags";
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
  gateway?: Partial<GatewayOptions>;
};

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
};

const LIMIT_TO_TOOLS = (r: OrchestratorResult, toolStatuses: string[]): RunOutcome =>
  r.removedUntraced > 0 || toolStatuses.some((s) => s !== "ok") ? "partial" : "answered";

async function chooseMode(deps: CopilotDeps): Promise<{ mode: RunMode; remaining: number }> {
  const flagsOk = deps.liveAvailable ?? liveAvailable();
  if (!flagsOk || !deps.liveProvider) return { mode: "practice", remaining: 0 };
  try {
    const s = await deps.audit.status();
    const remaining = s.monthlyBudgetPence * 1000 - s.usedMillipence;
    if (!s.liveMode || s.paused || remaining <= 0) return { mode: "practice", remaining: 0 };
    return { mode: "live", remaining };
  } catch {
    return { mode: "practice", remaining: 0 };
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
    // A live run refused for budget or pause still gets a practice answer.
    if (mode === "live" && e instanceof AiRunRefused && e.kind === "limit") {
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
  };
}

/** Answers a manager's question. The caller has already stopped allergen-safety questions. */
export async function askManagerCopilot(
  deps: CopilotDeps,
  question: string,
  options: { requestId?: string | null } = {},
): Promise<CopilotResult> {
  const level = effectiveLevel(deps.requestedLevel);
  const chosen = await chooseMode(deps);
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

  const executor = new ToolExecutor({ scope: deps.scope, db: deps.db }, deps.registry, level, {
    store: deps.audit,
    runId,
  });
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
    console.error("[ai] copilot run failed", { kind: (e as Error)?.name });
    result = {
      statements: [{ text: deps.t("statements.error"), label: "unknown", sources: [] }],
      removedUntraced: 0,
      downgraded: 0,
      providerTurns: 0,
    };
    outcome = "error";
  }

  const statements = [...result.statements];
  if (result.removedUntraced > 0) {
    statements.push({ text: deps.t("statements.removed"), label: "unknown", sources: [] });
  }
  const live = gateway !== practice;
  await deps.audit
    .finishRun(runId, {
      outcome,
      provider: fallback || !live ? "practice" : gateway.provider.id,
      model: live ? gateway.lastModel : null,
      inputTokens: live ? gateway.usage.inputTokens : 0,
      outputTokens: live ? gateway.usage.outputTokens : 0,
      costMillipence: live ? gateway.usage.costMillipence : 0,
      fallback,
      guardRemoved: result.removedUntraced,
      answer: statements.map((s) => ({ label: s.label, sources: s.sources })),
    })
    .catch(() => console.error("[ai] run audit failed"));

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
  const executor = new ToolExecutor({ scope: deps.scope, db: deps.db }, deps.registry, level, {
    store: deps.audit,
    runId,
  });
  const allowed = new Set(permittedTools(deps.registry, deps.scope, level).map((t) => t.name));
  let statements: Statement[];
  let outcome: RunOutcome = "answered";
  try {
    const payloads = [];
    for (const name of BRIEFING_TOOLS) {
      if (!allowed.has(name)) continue;
      const input =
        name === "labour_summary" ? { from: deps.scope.today, to: deps.scope.today } : {};
      payloads.push(await executor.call(name, input));
    }
    const guarded = guardStatements(
      composeStatements(deps.t, payloads),
      executor.allowedNumbers(""),
      new Set(executor.sources().map((s) => s.id)),
    );
    statements = guarded.statements;
    if (guarded.removedUntraced || payloads.some((p) => p.status !== "ok")) outcome = "partial";
  } catch (e) {
    console.error("[ai] briefing failed", { kind: (e as Error)?.name });
    statements = [{ text: deps.t("statements.error"), label: "unknown", sources: [] }];
    outcome = "error";
  }
  await deps.audit
    .finishRun(runId, {
      outcome,
      provider: "practice",
      model: null,
      inputTokens: 0,
      outputTokens: 0,
      costMillipence: 0,
      fallback: false,
      guardRemoved: 0,
      answer: statements.map((s) => ({ label: s.label, sources: s.sources })),
    })
    .catch(() => console.error("[ai] run audit failed"));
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
  };
}
