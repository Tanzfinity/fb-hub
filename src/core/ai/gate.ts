import "server-only";

import type { CoreStatus } from "./audit";
import { liveAvailable } from "./flags";
import { isProtectedTopic } from "./topics";

/**
 * The one gate in front of every live model call (Copilot, briefing and the assistant's SOP
 * answers). A call may go live only when ALL of these hold:
 *
 *  1. the global kill switch AI_CORE_KILL_SWITCH is not set;
 *  2. the AI_CORE_LIVE flag is set;
 *  3. the provider key is on the server;
 *  4. the business has chosen live answers;
 *  5. the business is not paused (ai_settings.core_paused);
 *  6. the business has budget left this month;
 *  7. the question is not about pay, HR or anyone's health;
 *  8. the database accepts the server's proof (AI_CORE_RUN_SECRET against the stored hash):
 *     checked by ai_run_begin() for Copilot runs and by ai_live_proof_ok() for SOP answers.
 *
 * Anything else, including a failure to read the business's status, means practice mode.
 * The database checks 4–6 again when a live run starts, and the provider client checks 1–3
 * again before it is constructed (providers/anthropic.ts).
 */

export type LiveBlock =
  "flags" | "protected_topic" | "not_live" | "paused" | "budget" | "status_unavailable" | "proof";

export type LiveDecision =
  { live: true; remainingMillipence: number } | { live: false; reason: LiveBlock };

export async function decideLive(
  readStatus: () => Promise<CoreStatus>,
  options: {
    question?: string;
    flags?: boolean;
    /**
     * For live calls that do not start an AI run (SOP answers): whether the database accepts
     * the server's proof. A Copilot run is checked by ai_run_begin() instead.
     */
    proof?: () => Promise<boolean>;
  } = {},
): Promise<LiveDecision> {
  if (!(options.flags ?? liveAvailable())) return { live: false, reason: "flags" };
  if (options.question !== undefined && isProtectedTopic(options.question)) {
    return { live: false, reason: "protected_topic" };
  }
  let s: CoreStatus;
  try {
    s = await readStatus();
  } catch {
    return { live: false, reason: "status_unavailable" };
  }
  if (!s.liveMode) return { live: false, reason: "not_live" };
  if (s.paused) return { live: false, reason: "paused" };
  if (!s.budgetLeft) return { live: false, reason: "budget" };
  // Only assistant managers see the figures; for anyone else the database's own budget
  // check at the start of the run and the per-run cap limit the spend.
  const remaining =
    s.monthlyBudgetPence === null || s.usedMillipence === null
      ? Number.POSITIVE_INFINITY
      : s.monthlyBudgetPence * 1000 - s.usedMillipence;
  if (remaining <= 0) return { live: false, reason: "budget" };
  if (options.proof) {
    let accepted = false;
    try {
      accepted = await options.proof();
    } catch {
      accepted = false;
    }
    if (!accepted) return { live: false, reason: "proof" };
  }
  return { live: true, remainingMillipence: remaining };
}
