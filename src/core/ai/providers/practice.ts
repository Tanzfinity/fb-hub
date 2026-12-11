import type { Translate } from "@/core/server-action";
import { addDays } from "@/core/time";
import type { Statement } from "../answer";
import { composeStatements, type ToolPayload } from "../compose";
import { unfenceToolData } from "../orchestrator";
import { PROTECTED_TOPIC } from "../topics";
import type { AiMessage, AiProvider, AiRequest, AiResponse, AiToolCallBlock } from "../types";

/**
 * Practice mode as a provider: a deterministic planner with no AI service behind it. It reads
 * the question, picks tools by keyword from the tools it was offered, and once the results are
 * back composes labelled, cited statements with fixed wording. It never costs anything, so it
 * is the default and the fallback whenever a live model is off, over budget or failing.
 */

export const TOOL_KEYWORDS: Record<string, RegExp> = {
  action_centre_items:
    /\b(attention|priorit\w*|urgent|overdue|action centre|actions?|focus|first|problems?|wrong|today|now)\b/i,
  checklists_today: /\b(checklists?|checks?|opening|closing|close down|open up)\b/i,
  food_safety_today:
    /\b(food safety|temperatures?|fridges?|freezers?|probe|cleaning|deliver\w*|out of range)\b/i,
  maintenance_open_jobs:
    /\b(maintenance|repairs?|broken|faults?|engineers?|contractors?|fix\w*|jobs?)\b/i,
  certificates_expiring: /\b(certificates?|certificat\w*|qualifications?|expir\w*|renew\w*)\b/i,
  labour_summary:
    /\b(labou?r|hours|rota|staffing|budget|over ?budget|shifts?|covers|wages? bill|overstaffed|understaffed)\b/i,
  approvals_waiting:
    /\b(approv\w*|waiting for me|requests?|swaps?|leave requests?|sign[- ]?off)\b/i,
  incidents_open: /\b(incidents?|accidents?|issues?|complaints?|near miss\w*|reported)\b/i,
  haccp_plan_status:
    /\b(haccp|food safety (management )?plan|critical control points?|ccps?|hazard analysis)\b/i,
  suppliers_attention: /\b(suppliers?|unapproved|supplier approval)\b/i,
  reg_search:
    /\b(regulat\w*|legislation|laws?|guidance|rules? on|new rules|compliance|legal requirements?)\b/i,
  reg_obligations: /\b(obligations?|what do we need to do|duties|deadlines?)\b/i,
  // Staff tools: about the person asking ("my …"), so a manager's question does not match.
  my_shifts: /\b(my (next )?(shifts?|rota)|when am i (working|on)|am i working)\b/i,
  my_tasks: /\b(my (tasks?|jobs|to-?dos?)|what do i (need|have) to do)\b/i,
  my_requests: /\bmy (requests?|leave|holidays?|availability|time off)\b/i,
  procedures_for_me: /\b(procedures?|sops?)\b/i,
};

const BRIEFING =
  /\b(brief\w*|summary|summari[sz]e|overview|round[- ]?up|how are we|what'?s happening|everything)\b/i;

export { PROTECTED_TOPIC };

/** The labour period a question asks about (Monday-to-Sunday weeks, London dates). */
export function periodFor(question: string, today: string): { from: string; to: string } {
  const q = question.toLowerCase();
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const monday = addDays(today, -dow);
  if (/\byesterday\b/.test(q)) return { from: addDays(today, -1), to: addDays(today, -1) };
  if (/\btoday\b/.test(q)) return { from: today, to: today };
  if (/\btomorrow\b/.test(q)) return { from: addDays(today, 1), to: addDays(today, 1) };
  if (/\blast week\b/.test(q)) return { from: addDays(monday, -7), to: addDays(monday, -1) };
  if (/\bnext week\b/.test(q)) return { from: addDays(monday, 7), to: addDays(monday, 13) };
  return { from: monday, to: addDays(monday, 6) };
}

/** Tools whose keywords a question matches (whether or not this person may use them). */
export function matchedTools(question: string): string[] {
  return Object.keys(TOOL_KEYWORDS).filter((name) => TOOL_KEYWORDS[name].test(question));
}

/**
 * Which of the offered tools a question needs (deterministic, ordered), and which tools it
 * asks about that this person may not use (reported as "could not check", never guessed).
 */
export function planTools(
  question: string,
  offered: string[],
): { tools: string[]; unavailable: string[] } {
  if (BRIEFING.test(question)) return { tools: offered, unavailable: [] };
  const matched = matchedTools(question);
  const tools = offered.filter((name) => matched.includes(name));
  const unavailable = matched.filter((name) => !offered.includes(name));
  if (tools.length || unavailable.length || PROTECTED_TOPIC.test(question)) {
    return { tools, unavailable };
  }
  // A vague question gets the attention summary.
  return {
    tools: offered.filter((n) => n === "action_centre_items" || n === "approvals_waiting"),
    unavailable: [],
  };
}

function lastUserText(messages: AiMessage[]): string {
  for (const m of messages) {
    if (m.role === "user") {
      const text = m.content.find((b) => b.type === "text");
      if (text && text.type === "text") return text.text;
    }
  }
  return "";
}

function toolPayloads(messages: AiMessage[]): ToolPayload[] {
  const out: ToolPayload[] = [];
  for (const m of messages) {
    if (m.role !== "user") continue;
    for (const b of m.content) {
      if (b.type !== "tool_result") continue;
      try {
        out.push(JSON.parse(unfenceToolData(b.content)) as ToolPayload);
      } catch {
        // A malformed result is skipped; the guard reports what is missing.
      }
    }
  }
  return out;
}

export class PracticeProvider implements AiProvider {
  readonly id = "practice" as const;
  readonly deterministic = true;

  constructor(
    private readonly t: Translate,
    private readonly today: string,
    /** The question as asked (the conversation's first user text is the context pack). */
    private readonly question: string,
  ) {}

  async generate(request: AiRequest): Promise<AiResponse> {
    const zero = { inputTokens: 0, outputTokens: 0 };
    const answer = (statements: Statement[]): AiResponse => ({
      content: [{ type: "text", text: JSON.stringify({ statements }) }],
      stopReason: "end",
      usage: zero,
      model: "practice",
    });
    const question = this.question || lastUserText(request.messages);
    const hasResults = request.messages.some(
      (m) => m.role === "user" && m.content.some((b) => b.type === "tool_result"),
    );
    if (!hasResults) {
      const plan = planTools(
        question,
        request.tools.map((t) => t.name),
      );
      if (plan.tools.length) {
        const calls: AiToolCallBlock[] = plan.tools.map((name, i) => ({
          type: "tool_call",
          id: `practice_${i}`,
          name,
          input: name === "labour_summary" ? periodFor(question, this.today) : {},
        }));
        return { content: calls, stopReason: "tool_calls", usage: zero, model: "practice" };
      }
      return answer(this.preamble(question, plan.unavailable, true));
    }
    const payloads = toolPayloads(request.messages);
    const called = new Set(payloads.map((p) => p.tool));
    const unavailable = matchedTools(question).filter((n) => !called.has(n));
    return answer([
      ...this.preamble(question, unavailable, false),
      ...composeStatements(this.t, payloads),
    ]);
  }

  /** "Could not check" lines for protected topics and tools this person may not use. */
  private preamble(question: string, unavailable: string[], alone: boolean): Statement[] {
    const out: Statement[] = [];
    if (PROTECTED_TOPIC.test(question)) {
      out.push({ text: this.t("statements.protected"), label: "unknown", sources: [] });
    }
    for (const name of unavailable) {
      out.push({
        text: this.t("statements.notPermitted", { tool: this.t(`tools.${name}`) }),
        label: "unknown",
        sources: [],
      });
    }
    if (alone && !out.length) {
      out.push({ text: this.t("statements.noTool"), label: "unknown", sources: [] });
    }
    return out;
  }
}
