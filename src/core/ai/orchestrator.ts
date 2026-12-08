import { formatDate } from "@/core/time";
import {
  ANSWER_INSTRUCTIONS,
  guardStatements,
  numbersIn,
  numbersInValue,
  parseModelAnswer,
  type GuardResult,
} from "./answer";
import { auditInput, type AiAuditStore } from "./audit";
import { payloadOf, type ToolPayload } from "./compose";
import type { AuthorityLevel } from "./flags";
import type { AiGateway } from "./gateway";
import { permittedTools, runToolCall, type ToolCallRecord } from "./tools/policy";
import { toolSpec, type SourceRef, type ToolContext, type ToolRegistry } from "./tools/registry";
import {
  AiProviderError,
  textOf,
  toolCallsOf,
  type AiMessage,
  type AiToolResultBlock,
  type TaskClass,
} from "./types";

/**
 * The orchestrator: a bounded tool loop. The model sees only the tools this person may use;
 * every call goes through the policy engine and is audited; at most MAX_TOOL_CALLS calls run
 * per run (results are cached, so a fallback attempt reuses them instead of reading again);
 * the final answer passes the faithfulness guard before anyone sees it.
 */

export const MAX_TOOL_CALLS = 8;
const MAX_TURNS = 5;
const MAX_TOKENS = 4000;

/** Runs tools for one run: policy, cache, call limit, source numbering and audit. */
export class ToolExecutor {
  readonly records: ToolCallRecord[] = [];
  private readonly cache = new Map<string, ToolCallRecord>();
  private sourceN = 0;

  constructor(
    private readonly ctx: ToolContext,
    readonly registry: ToolRegistry,
    readonly level: AuthorityLevel,
    private readonly audit: { store: AiAuditStore; runId: string } | null,
  ) {}

  get callCount() {
    return this.records.length;
  }

  get scope() {
    return this.ctx.scope;
  }

  async call(name: string, input: unknown): Promise<ToolPayload> {
    const key = `${name}:${JSON.stringify(input ?? {})}`;
    const cached = this.cache.get(key);
    if (cached) return payloadOf(name, cached.result);
    if (this.records.length >= MAX_TOOL_CALLS) {
      return {
        tool: name,
        status: "error",
        message: "Tool call limit reached for this question. Answer with what you have.",
      };
    }
    const record = await runToolCall(this.ctx, this.registry, name, input, this.level, () => {
      this.sourceN += 1;
      return `S${this.sourceN}`;
    });
    this.records.push(record);
    this.cache.set(key, record);
    if (this.audit) {
      const r = record.result;
      await this.audit.store
        .recordToolCall(this.audit.runId, {
          seq: this.records.length,
          tool: /^[a-z][a-z0-9_]{0,47}$/.test(name) ? name : "unknown_tool",
          status: r.status,
          reason: r.status === "not_permitted" ? r.reason : null,
          sensitivity: record.sensitivity,
          access: record.access,
          input: auditInput(input),
          sources: r.status === "ok" ? r.sources : [],
          durationMs: record.durationMs,
        })
        // The audit write is checked by the database; a failure must not hide the answer,
        // but it is never silent either.
        .catch(() => console.error("[ai] tool call audit failed", { tool: name }));
    }
    return payloadOf(name, record.result);
  }

  sources(): SourceRef[] {
    return this.records.flatMap((r) => (r.result.status === "ok" ? r.result.sources : []));
  }

  payloads(): ToolPayload[] {
    return this.records.map((r) => payloadOf(r.tool, r.result));
  }

  /** Every number an answer may use: tool results, the question and today's date. */
  allowedNumbers(question: string): Set<string> {
    const set = new Set<string>();
    for (const r of this.records) if (r.result.status === "ok") numbersInValue(r.result.data, set);
    for (const n of numbersIn(question)) set.add(n);
    for (const n of numbersIn(formatDate(this.scope.today))) set.add(n);
    return set;
  }
}

export class UnparseableAnswer extends Error {}

export type ContextPack = {
  organisationName: string;
  propertyName: string | null;
  roleName: string;
  today: string;
};

export function systemPrompt(pack: ContextPack, toolNames: string[]): string {
  return [
    "You are the Manager Copilot in Taventra Hub, a hospitality operations app. You help a manager decide what to do next.",
    "Use British English, dates as DD/MM/YYYY and 24-hour times. Be brief.",
    "Use ONLY the tools given and their results. If a tool result says NOT PERMITTED, say you could not check it; never guess.",
    "You can only recommend. You cannot change anything, and suggestions are for a person to act on.",
    "Never say whether food is safe for someone with an allergy, and never claim anything makes the business legally compliant or food safe.",
    "Pay, wages, HR and health information are never available to you.",
    `Context: business "${pack.organisationName}"; property ${pack.propertyName ? `"${pack.propertyName}"` : "all the person's properties"}; role "${pack.roleName}"; today ${formatDate(pack.today)} (Europe/London).`,
    `Tools you may use: ${toolNames.length ? toolNames.join(", ") : "none"}.`,
    ANSWER_INSTRUCTIONS,
  ].join("\n");
}

export type OrchestratorResult = GuardResult & { providerTurns: number };

/** One attempt with one provider. Throws AiProviderError or UnparseableAnswer on failure. */
export async function orchestrate(
  gateway: AiGateway,
  executor: ToolExecutor,
  question: string,
  pack: ContextPack,
  taskClass: TaskClass = "copilot",
): Promise<OrchestratorResult> {
  const tools = permittedTools(executor.registry, executor.scope, executor.level);
  const specs = tools.map(toolSpec);
  const system = systemPrompt(
    pack,
    tools.map((t) => t.name),
  );
  const messages: AiMessage[] = [{ role: "user", content: [{ type: "text", text: question }] }];

  for (let turn = 1; turn <= MAX_TURNS; turn += 1) {
    const exhausted = executor.callCount >= MAX_TOOL_CALLS || turn === MAX_TURNS;
    const response = await gateway.generate(taskClass, {
      system,
      messages,
      tools: exhausted ? [] : specs,
      maxTokens: MAX_TOKENS,
    });
    const calls = toolCallsOf(response.content);
    if (!calls.length || exhausted) {
      const statements = parseModelAnswer(textOf(response.content));
      if (!statements) throw new UnparseableAnswer("unparseable");
      const result = guardStatements(
        statements,
        executor.allowedNumbers(question),
        new Set(executor.sources().map((s) => s.id)),
      );
      return { ...result, providerTurns: turn };
    }
    if (response.stopReason === "max_tokens") throw new AiProviderError("invalid_request");
    messages.push({ role: "assistant", content: response.content });
    const results: AiToolResultBlock[] = [];
    // One at a time, so the call limit and the audit order are exact.
    for (const c of calls) {
      const payload = await executor.call(c.name, c.input);
      results.push({
        type: "tool_result",
        callId: c.id,
        content: JSON.stringify(payload),
        isError: payload.status !== "ok",
      });
    }
    const content: (AiToolResultBlock | { type: "text"; text: string })[] = [...results];
    if (executor.callCount >= MAX_TOOL_CALLS) {
      content.push({ type: "text", text: "Tool limit reached. Answer now with what you have." });
    }
    messages.push({ role: "user", content });
  }
  throw new UnparseableAnswer("no answer");
}
