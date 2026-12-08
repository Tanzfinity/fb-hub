import "server-only";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { ASSISTANT_LIVE_MODELS } from "@/core/ai/models";
import { anthropicClient, isAnthropicConfigured } from "@/core/ai/providers/anthropic";

/**
 * The connection to the AI service (Anthropic's Claude), used only for "live" answers.
 *
 * NOT IN USE YET: the owner has not opened an account or approved spend. Nothing here runs
 * unless ANTHROPIC_API_KEY is set on the server (Vercel environment variable, never committed)
 * AND the business has switched the assistant to live answers. Until then every answer comes
 * from practice mode (./practice.ts).
 *
 * Rules kept here as well as in the prompts:
 *  - the key stays on the server; the browser never talks to the AI service;
 *  - the AI only sees the SOP text or the record summaries the person could already open;
 *  - no HR & Pay data, no names of staff beyond what a record title already contains;
 *  - allergen safety questions never reach the AI (they are stopped before this file).
 */

/**
 * Models chosen with the owner on 04/12/2026. They are named only in the AI Core's model
 * routing config (src/core/ai/models.ts); re-check prices there before switching live.
 */
export const LIVE_MODELS = ASSISTANT_LIVE_MODELS;

const MAX_TOKENS = 2000;

export function isLiveConfigured(): boolean {
  return isAnthropicConfigured();
}

function client() {
  // One connection point to the AI service, shared with the AI Core's live adapter.
  return anthropicClient({ maxRetries: 1, timeoutMs: 45_000 });
}

export type LiveUsage = { model: string; inputTokens: number; outputTokens: number };
export class LiveDeclined extends Error {}

const SOP_SYSTEM = `You answer hospitality staff questions using ONLY the business's own standard operating procedures (SOPs) given to you.
- Use British English. Keep answers short and practical: a one-sentence answer, then the steps.
- Only use what the SOPs say. If they do not answer the question, set found to false and say so; never guess or add outside advice.
- Never say whether a dish or food is safe or suitable for someone with an allergy or intolerance; tell them to check the approved allergen information and ask a manager or the chef.
- Never claim that following an answer makes the business legally compliant or food safe.
- Say which SOP numbers you used.`;

const SopAnswer = z.object({
  found: z.boolean(),
  answer: z.string(),
  steps: z.array(z.string()),
  used_sop_numbers: z.array(z.number().int()),
});

export async function liveSopAnswer(
  question: string,
  sops: { title: string; body: string }[],
): Promise<{ answer: z.infer<typeof SopAnswer>; usage: LiveUsage }> {
  const context = sops
    .map(
      (s, i) =>
        `<sop number="${i + 1}" title="${escapeAttr(s.title)}">\n${s.body.slice(0, 6000)}\n</sop>`,
    )
    .join("\n\n");
  const response = await client().messages.parse({
    model: LIVE_MODELS.sop,
    max_tokens: MAX_TOKENS,
    output_config: { effort: "low", format: zodOutputFormat(SopAnswer) },
    system: SOP_SYSTEM,
    messages: [
      {
        role: "user",
        content: `${context}\n\nQuestion from a member of staff: ${question}`,
      },
    ],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new LiveDeclined("declined");
  }
  return {
    answer: response.parsed_output,
    usage: {
      model: LIVE_MODELS.sop,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    },
  };
}

const COPILOT_SYSTEM = `You are the Manager Copilot in a hospitality operations app. You help a manager decide what to do next.
- Use ONLY the records given to you (a JSON summary of what this manager can already see). Never invent figures, names or events.
- Use British English, dates as DD/MM/YYYY and 24-hour times. Be brief: at most four short paragraphs.
- You can only suggest. Suggested tasks are drafts that a person reviews; at most three, each a short clear action.
- Never say whether food is safe for someone with an allergy, and never claim that anything makes the business legally compliant or food safe.
- If the records do not answer the question, say what you can see instead.`;

const CopilotAnswer = z.object({
  paragraphs: z.array(z.string()),
  suggested_tasks: z.array(z.object({ title: z.string(), detail: z.string() })),
});

export async function liveCopilotAnswer(
  question: string,
  records: unknown,
  today: string,
): Promise<{ answer: z.infer<typeof CopilotAnswer>; usage: LiveUsage }> {
  const response = await client().messages.parse({
    model: LIVE_MODELS.copilot,
    max_tokens: MAX_TOKENS,
    output_config: { effort: "low", format: zodOutputFormat(CopilotAnswer) },
    system: COPILOT_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Today is ${today} (Europe/London).\n<records>\n${JSON.stringify(records).slice(0, 20000)}\n</records>\n\nManager's question: ${question}`,
      },
    ],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new LiveDeclined("declined");
  }
  return {
    answer: response.parsed_output,
    usage: {
      model: LIVE_MODELS.copilot,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    },
  };
}

function escapeAttr(text: string) {
  return text.replace(/[<>"&]/g, " ");
}
