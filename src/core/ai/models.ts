import type { ModelTier, TaskClass } from "./types";

/**
 * Model routing: the ONE place that names models. Everything else asks for a task class
 * and gets a tier, then a model, from here. Changing provider or model means editing this
 * file only (plus re-running the evaluation set).
 *
 * Prices are list prices in US dollars per million tokens, taken from Anthropic's published
 * model table as cached on 03/11/2026 [S]. They are used only to estimate spend against each
 * organisation's monthly budget. Re-check them, and the exchange rate below, before the live
 * adapter is ever switched on (docs/AI_CORE.md §Activation).
 */

export type ModelConfig = {
  id: string;
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
};

export const MODELS: Record<ModelTier, ModelConfig> = {
  small: { id: "claude-haiku-5-5", inputUsdPerMTok: 0.1, outputUsdPerMTok: 0.5 },
  mid: { id: "claude-sonnet-5-5", inputUsdPerMTok: 2, outputUsdPerMTok: 10 },
  top: { id: "claude-opus-5-5", inputUsdPerMTok: 4, outputUsdPerMTok: 20 },
};

/** Task class → tier: small for classification and SOP answers, mid for tool reasoning. */
export const ROUTING: Record<TaskClass, ModelTier> = {
  classify: "small",
  sop_answer: "small",
  copilot: "mid",
  briefing: "mid",
  // Rare, complex analysis only; nothing routes here in v0.
  analysis: "top",
};

/** Pence per US dollar used for estimates only [A]: an assumption, not a quoted rate. */
export const PENCE_PER_USD = 80;

export function tierFor(taskClass: TaskClass): ModelTier {
  return ROUTING[taskClass];
}

export function modelFor(taskClass: TaskClass): ModelConfig {
  return MODELS[tierFor(taskClass)];
}

/** Every model identifier this file knows (used to validate audit rows and tests). */
export function knownModelIds(): string[] {
  return Object.values(MODELS).map((m) => m.id);
}

/**
 * Estimated cost of a call in millipence (thousandths of a penny), rounded up so estimates
 * never under-count against a budget.
 */
export function estimateCostMillipence(
  model: ModelConfig,
  usage: { inputTokens: number; outputTokens: number },
): number {
  const usd =
    (usage.inputTokens * model.inputUsdPerMTok + usage.outputTokens * model.outputUsdPerMTok) /
    1_000_000;
  return Math.ceil(usd * PENCE_PER_USD * 1000);
}

/** The live SOP and Copilot answers in the assistant module use these tiers. */
export const ASSISTANT_LIVE_MODELS = {
  sop: MODELS[ROUTING.sop_answer].id,
  copilot: MODELS[ROUTING.copilot].id,
} as const;
