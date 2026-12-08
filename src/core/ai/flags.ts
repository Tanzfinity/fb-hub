/**
 * AI Core switches. All default to the safe state: no live model, Level 1 only.
 *
 *  - AI_CORE_KILL_SWITCH=1  global kill switch: no request reaches any model provider; the
 *                           Copilot answers in practice (deterministic) mode only.
 *  - AI_CORE_LIVE=1         feature flag for the live adapter. It also needs the provider key
 *                           on the server, and the organisation's own setting (mode "live",
 *                           not paused, within budget). The owner has not approved live use.
 *
 * Per-organisation pause lives in the database (ai_settings.core_paused) and is checked by
 * the gateway and again by ai_run_begin().
 */

type Env = Record<string, string | undefined>;

export function killSwitchOn(env: Env = process.env): boolean {
  return env.AI_CORE_KILL_SWITCH === "1";
}

export function liveFlagOn(env: Env = process.env): boolean {
  return env.AI_CORE_LIVE === "1";
}

export function providerKeyPresent(env: Env = process.env): boolean {
  return Boolean(env.ANTHROPIC_API_KEY);
}

/** The live adapter may be used at all (before per-organisation checks). */
export function liveAvailable(env: Env = process.env): boolean {
  return !killSwitchOn(env) && liveFlagOn(env) && providerKeyPresent(env);
}

/**
 * Authority levels: 1 Recommend (read tools, answers with sources), 2 Prepare (proposals a
 * person approves), 3 Execute (owner-enabled low-risk actions). Only Level 1 is active in v0;
 * raising this needs a code change, a review and the owner's approval.
 */
export const AUTHORITY_LEVELS = [1, 2, 3] as const;
export type AuthorityLevel = (typeof AUTHORITY_LEVELS)[number];
export const MAX_ACTIVE_AUTHORITY_LEVEL: AuthorityLevel = 1;

/** The assistant setting maps onto authority levels: suggest → 1, draft → 2, routine → 3. */
export function levelForAutomation(automation: "suggest" | "draft" | "routine"): AuthorityLevel {
  return automation === "suggest" ? 1 : automation === "draft" ? 2 : 3;
}

/** The level the AI Core actually runs at: never above the active maximum. */
export function effectiveLevel(requested: AuthorityLevel): AuthorityLevel {
  return Math.min(requested, MAX_ACTIVE_AUTHORITY_LEVEL) as AuthorityLevel;
}
