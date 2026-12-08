/**
 * Taventra AI Core: the provider interface. Every model provider (the deterministic practice
 * planner, the scripted mock used in tests and the live adapter) speaks this shape, so the
 * gateway, orchestrator, audit and evaluations never depend on one vendor's SDK.
 *
 * Pure types and small helpers only: no database, no network.
 */

/** Model tiers. The model routing config (./models.ts) maps each tier to a model. */
export const MODEL_TIERS = ["small", "mid", "top"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

/** What a request is for; the routing config picks the tier from this. */
export const TASK_CLASSES = ["classify", "sop_answer", "copilot", "briefing", "analysis"] as const;
export type TaskClass = (typeof TASK_CLASSES)[number];

export type AiTextBlock = { type: "text"; text: string };
export type AiToolCallBlock = { type: "tool_call"; id: string; name: string; input: unknown };
export type AiToolResultBlock = {
  type: "tool_result";
  callId: string;
  /** JSON text given back to the model. */
  content: string;
  isError?: boolean;
};

export type AiContentBlock = AiTextBlock | AiToolCallBlock | AiToolResultBlock;

export type AiMessage =
  | { role: "user"; content: (AiTextBlock | AiToolResultBlock)[] }
  | { role: "assistant"; content: (AiTextBlock | AiToolCallBlock)[] };

/** A tool as the model sees it: name, description and a JSON Schema for its input. */
export type AiToolSpec = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type AiUsage = { inputTokens: number; outputTokens: number };

export type AiStopReason = "end" | "tool_calls" | "max_tokens" | "refusal";

export type AiRequest = {
  taskClass: TaskClass;
  /** Resolved model identifier (from the routing config); providers that need none ignore it. */
  model: string;
  system: string;
  messages: AiMessage[];
  tools: AiToolSpec[];
  maxTokens: number;
  /** Aborted by the gateway on timeout. */
  signal?: AbortSignal;
};

export type AiResponse = {
  content: (AiTextBlock | AiToolCallBlock)[];
  stopReason: AiStopReason;
  usage: AiUsage;
  /** The model that answered (or the provider's own name for the deterministic ones). */
  model: string;
};

export type ProviderId = "practice" | "mock" | "anthropic";

export interface AiProvider {
  readonly id: ProviderId;
  /** True when answers come from code, not a model: no cost, no budget. */
  readonly deterministic: boolean;
  generate(request: AiRequest): Promise<AiResponse>;
}

export const PROVIDER_ERROR_KINDS = [
  "timeout",
  "rate_limited",
  "unavailable",
  "refused",
  "invalid_request",
  "not_configured",
  "aborted",
  "budget_exhausted",
] as const;
export type ProviderErrorKind = (typeof PROVIDER_ERROR_KINDS)[number];

/** A provider failure. `retryable` tells the gateway whether another attempt can help. */
export class AiProviderError extends Error {
  constructor(
    public readonly kind: ProviderErrorKind,
    message?: string,
  ) {
    super(message ?? kind);
    this.name = "AiProviderError";
  }
  get retryable(): boolean {
    return this.kind === "timeout" || this.kind === "rate_limited" || this.kind === "unavailable";
  }
}

export function textOf(content: AiResponse["content"]): string {
  return content
    .filter((b): b is AiTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

export function toolCallsOf(content: AiResponse["content"]): AiToolCallBlock[] {
  return content.filter((b): b is AiToolCallBlock => b.type === "tool_call");
}
