import type { AiGateway } from "@/core/ai/gateway";
import { AiProviderError, textOf } from "@/core/ai/types";
import { checkCitations } from "./check";
import { practiceAnalysis } from "./practice";
import { buildAnalysisRequest } from "./prompt";
import { analysisFieldsSchema, type AnalysisSection, type VersionChanges } from "./schema";

/**
 * Explains the versions waiting in the queue (reg_admin_analysis_queue), started by a platform
 * admin from the Console. Practice explanations cost nothing; a live one goes through the AI Core
 * gateway with no tools, is parsed into the fixed form and checked against the text before it is
 * recorded. The database checks the server's proof and the platform budget again on every record.
 */

export type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;

export type QueueEntry = {
  version_id: string;
  item_id: string;
  title: string;
  authority: string | null;
  changes: VersionChanges;
  sections: AnalysisSection[] | null;
};

export type AnalyseDeps = {
  rpc: Rpc;
  /** Null: practice. A fresh gateway per version, so each has its own 20p cap. */
  live: { gateway: () => AiGateway; proof: string } | null;
};

export type AnalyseResult = {
  method: "ai_practice" | "ai_live";
  recorded: number;
  failed: number;
  /** Statements removed because their quote was not in the text. */
  dropped: number;
  stoppedForBudget: boolean;
};

const MAX_OUTPUT_TOKENS = 2000;

class BudgetStop extends Error {}

/** The JSON object in a reply, with or without a code fence. */
export function parseReply(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const raw = (fenced ? fenced[1] : text).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function record(deps: AnalyseDeps, args: Record<string, unknown>) {
  const { error } = await deps.rpc("reg_admin_record_analysis", args);
  if (!error) return;
  if (error.message?.includes("ai_live_refused")) throw new BudgetStop();
  throw Object.assign(new Error(error.message ?? "record failed"), { code: error.code });
}

export async function analyseWaiting(deps: AnalyseDeps, limit = 10): Promise<AnalyseResult> {
  const method = deps.live ? "ai_live" : "ai_practice";
  const result: AnalyseResult = {
    method,
    recorded: 0,
    failed: 0,
    dropped: 0,
    stoppedForBudget: false,
  };
  const { data, error } = await deps.rpc("reg_admin_analysis_queue", {
    p_limit: limit,
    p_method: method,
  });
  if (error) throw Object.assign(new Error(error.message ?? "queue failed"), { code: error.code });
  const queue = (Array.isArray(data) ? data : []) as QueueEntry[];
  try {
    for (const entry of queue) {
      const sections = entry.sections ?? [];
      if (!sections.length) continue;
      if (!deps.live) {
        const checked = checkCitations(practiceAnalysis(sections, entry.changes), sections);
        await record(deps, {
          p_version: entry.version_id,
          p_method: "ai_practice",
          p_fields: checked.fields,
          p_run: { model: "practice", cost_millipence: 0 },
          p_proof: null,
        });
        result.recorded += 1;
        result.dropped += checked.dropped;
        continue;
      }
      const gateway = deps.live.gateway();
      const req = buildAnalysisRequest(entry, sections, entry.changes);
      const run = () => ({
        model: gateway.lastModel,
        input_tokens: gateway.usage.inputTokens,
        output_tokens: gateway.usage.outputTokens,
        cost_millipence: Math.ceil(gateway.usage.costMillipence),
      });
      let parsed: ReturnType<typeof analysisFieldsSchema.safeParse> | null = null;
      try {
        const response = await gateway.generate("analysis", {
          system: req.system,
          messages: [{ role: "user", content: [{ type: "text", text: req.user }] }],
          tools: [],
          maxTokens: MAX_OUTPUT_TOKENS,
        });
        parsed = analysisFieldsSchema.safeParse(parseReply(textOf(response.content)));
      } catch (e) {
        if (e instanceof AiProviderError && e.kind === "budget_exhausted") throw new BudgetStop();
        parsed = null;
      }
      if (!parsed?.success) {
        await deps.rpc("reg_admin_record_analysis_failure", {
          p_version: entry.version_id,
          p_method: "ai_live",
          p_run: { ...run(), error: parsed ? "reply_not_in_form" : "provider_error" },
        });
        result.failed += 1;
        continue;
      }
      const checked = checkCitations(parsed.data, sections);
      await record(deps, {
        p_version: entry.version_id,
        p_method: "ai_live",
        p_fields: checked.fields,
        p_run: run(),
        p_proof: deps.live.proof,
      });
      result.recorded += 1;
      result.dropped += checked.dropped;
    }
  } catch (e) {
    if (!(e instanceof BudgetStop)) throw e;
    result.stoppedForBudget = true;
  }
  return result;
}
