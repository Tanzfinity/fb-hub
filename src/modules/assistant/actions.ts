"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { getCurrentProperty } from "@/core/properties";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type ActionContext,
  type Translate,
} from "@/core/server-action";
import { can } from "@/core/tenancy";
import { supabaseAuditStore, type RunOutcome } from "@/core/ai/audit";
import { askManagerCopilot, copilotDecision, dailyBriefing } from "@/core/ai/copilot";
import { addDays, londonLocalToIso, londonToday } from "@/core/time";
import {
  AUTOMATION_LEVELS,
  DEFAULT_SETTINGS,
  detectTopics,
  isAllergenSafetyQuestion,
  isCopilotAllergenQuestion,
  MAX_QUESTION,
  MODES,
  type Answer,
  type AutomationLevel,
  type Mode,
  type Outcome,
  type Suggestion,
} from "./constants";
import { copilotDeps, coreAnswerParts, suggestionsFromCore } from "./core";
import {
  isLiveConfigured,
  LiveDeclined,
  liveSopAnswer,
  sopLiveDecision,
  type LiveUsage,
} from "./live";
import { practiceCopilotAnswer, practiceSopAnswer } from "./practice";
import { loadCopilotRecords } from "./records";
import { loaded } from "@/lib/supabase/loaded";

const NS = "assistant";
const questionSchema = z.string().trim().min(2).max(MAX_QUESTION);

async function settingsFor(ctx: ActionContext) {
  const { data } = await loaded(
    ctx.supabase
      .from("ai_settings")
      .select("mode, automation_level, monthly_limit")
      .eq("organisation_id", ctx.ws.organisation.id)
      .maybeSingle(),
  );
  const s = data ?? DEFAULT_SETTINGS;
  return { automation: s.automation_level as AutomationLevel };
}

/** The request log's outcome for an AI Core run (the log has no "partial"). */
function requestOutcome(o: RunOutcome): Exclude<Outcome, "pending"> {
  return o === "refused" ? "declined" : o === "partial" ? "answered" : o;
}

async function begin(
  ctx: ActionContext,
  kind: "sop" | "copilot",
  locationId: string | null,
  q: string,
  mode: Mode,
) {
  const { data, error } = await ctx.supabase.rpc("ai_begin_request", {
    p_organisation_id: ctx.ws.organisation.id,
    p_kind: kind,
    p_location_id: locationId,
    p_question: q,
    p_mode: mode,
  });
  if (error) await throwDbError(error);
  return data as string;
}

async function finish(
  ctx: ActionContext,
  id: string,
  outcome: Exclude<Outcome, "pending">,
  usage: LiveUsage | null,
  sources: unknown[],
  tasksCreated = 0,
) {
  // The log is best-effort: a failure here must not hide the answer.
  await ctx.supabase.rpc("ai_finish_request", {
    p_organisation_id: ctx.ws.organisation.id,
    p_request_id: id,
    p_outcome: outcome,
    p_model: usage?.model ?? null,
    p_input_tokens: usage?.inputTokens ?? 0,
    p_output_tokens: usage?.outputTokens ?? 0,
    p_sources: sources as never,
    p_tasks_created: tasksCreated,
  });
}

function safetyAnswer(
  t: Translate,
  base: string,
  ctx: ActionContext,
  kind: "sop" | "copilot",
): Answer {
  const sources = ctx.ws.enabledModules.has("allergens")
    ? [{ title: t("safety.allergensLink"), href: `${base}/allergens` }]
    : [];
  return {
    kind,
    outcome: "safety",
    mode: "practice",
    paragraphs: [t("safety.body"), t("safety.next")],
    sections: [],
    sources,
    suggestions: [],
    automation: "suggest",
  };
}

/** Staff question answered from the business's published SOPs. */
export async function askSop(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(
    fd,
    { namespace: NS, module: "assistant", permissions: ["assistant.ask"], revalidate: false },
    async (ctx) => {
      const { ws, supabase, t, base } = ctx;
      const parsed = questionSchema.safeParse(fd.get("question"));
      if (!parsed.success) throw new ActionError(t("errors.question"));
      const q = parsed.data;
      const { current } = await getCurrentProperty(ws);
      const locationId = current?.id ?? null;

      if (isAllergenSafetyQuestion(q)) {
        const id = await begin(ctx, "sop", locationId, q, "practice");
        await finish(ctx, id, "safety", null, []);
        return { status: "success", message: "", data: safetyAnswer(t, base, ctx, "sop") };
      }

      // The AI Core's one gate: global switches, the business's live mode, pause and budget.
      const store = supabaseAuditStore(supabase, ws.organisation.id);
      const decision = await sopLiveDecision(
        () => store.status(),
        q,
        () => store.liveProofOk(),
      );
      const mode: Mode = decision.live ? "live" : "practice";
      const id = await begin(ctx, "sop", locationId, q, mode);
      const { data: hits, error } = await supabase.rpc("assistant_search_sops", {
        p_organisation_id: ws.organisation.id,
        p_query: q,
        p_limit: mode === "live" ? 4 : 3,
      });
      if (error) {
        await finish(ctx, id, "error", null, []);
        throw new ActionError(t("errors.failed"));
      }
      const found = hits ?? [];
      const sourceLog = found.map((h) => ({ type: "sop", id: h.document_id }));

      if (mode === "practice" || !found.length) {
        const a = practiceSopAnswer(t, base, q, found);
        await finish(ctx, id, a.found ? "answered" : "no_source", null, sourceLog);
        return {
          status: "success",
          message: "",
          data: {
            kind: "sop",
            outcome: a.found ? "answered" : "no_source",
            mode: "practice",
            paragraphs: a.paragraphs,
            sections: a.sections,
            sources: a.sources,
            suggestions: [],
            automation: "suggest",
          } satisfies Answer,
        };
      }

      try {
        const { answer, usage } = await liveSopAnswer(q, found);
        const used = answer.used_sop_numbers
          .map((n) => found[n - 1])
          .filter((h): h is (typeof found)[number] => Boolean(h));
        const outcome = answer.found ? "answered" : "no_source";
        await finish(ctx, id, outcome, usage, sourceLog);
        return {
          status: "success",
          message: "",
          data: {
            kind: "sop",
            outcome,
            mode: "live",
            paragraphs: [answer.answer],
            sections: answer.steps.length
              ? [{ heading: null, lines: answer.steps.slice(0, 15) }]
              : [],
            sources: (used.length ? used : found.slice(0, 1)).map((h) => ({
              title: h.title,
              href: `${base}/sops/${h.document_id}`,
            })),
            suggestions: [],
            automation: "suggest",
          } satisfies Answer,
        };
      } catch (e) {
        await finish(ctx, id, e instanceof LiveDeclined ? "declined" : "error", null, sourceLog);
        throw new ActionError(
          e instanceof LiveDeclined ? t("errors.declined") : t("errors.failed"),
        );
      }
    },
  );
}

/**
 * Manager question answered by the Manager Copilot on the Taventra AI Core (Level 1,
 * Recommend): permitted read-only tools over records the manager can already see, labelled
 * and cited statements, a full audit, and practice mode unless a live model is switched on.
 */
export async function askCopilot(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(
    fd,
    { namespace: NS, module: "assistant", permissions: ["assistant.copilot"], revalidate: false },
    async (ctx) => {
      const { ws, supabase, t, base } = ctx;
      const parsed = questionSchema.safeParse(fd.get("question"));
      if (!parsed.success) throw new ActionError(t("errors.question"));
      const q = parsed.data;
      const { current } = await getCurrentProperty(ws);
      const locationId = current?.id ?? null;

      if (isCopilotAllergenQuestion(q)) {
        const id = await begin(ctx, "copilot", locationId, q, "practice");
        await finish(ctx, id, "safety", null, []);
        return { status: "success", message: "", data: safetyAnswer(t, base, ctx, "copilot") };
      }

      const { automation } = await settingsFor(ctx);
      const today = londonToday();
      const deps = await copilotDeps(ctx, current, automation, today);
      // One gate decision, shared by the request log and the AI Core run.
      deps.decision = await copilotDecision(deps, q);
      const mode: Mode = deps.decision.live ? "live" : "practice";
      const id = await begin(ctx, "copilot", locationId, q, mode);
      const result = await askManagerCopilot(deps, q, { requestId: id });
      if (result.refusal) {
        await finish(ctx, id, "declined", null, []);
        throw new ActionError(result.refusal);
      }
      const core = await coreAnswerParts(base, result);

      // Tasks, events and stock have no AI Core tools yet: they keep their practice summaries.
      const legacy = detectTopics(q).filter(
        (x): x is "tasks" | "events" | "stock" => x === "tasks" || x === "events" || x === "stock",
      );
      let extra: Pick<Answer, "paragraphs" | "sections" | "sources"> = {
        paragraphs: [],
        sections: [],
        sources: [],
      };
      if (legacy.length) {
        const records = await loadCopilotRecords(ws, supabase, locationId, legacy, {
          dayStart: londonLocalToIso(`${today}T00:00`)!,
          dayEnd: londonLocalToIso(`${addDays(today, 1)}T00:00`)!,
          weekEnd: londonLocalToIso(`${addDays(today, 8)}T00:00`)!,
        });
        const p = practiceCopilotAnswer(t, base, legacy, records);
        extra = { paragraphs: p.paragraphs, sections: p.sections, sources: p.sources };
      }

      // Automation level: suggest = text only; draft = the person creates each task;
      // routine = tasks for the person asking are created now (never for anyone else).
      const tasksOn = ws.enabledModules.has("tasks");
      let suggestions =
        tasksOn && automation !== "suggest" ? await suggestionsFromCore(t, result) : [];
      let created = 0;
      if (automation === "routine" && suggestions.length) {
        suggestions = await createOwnTasks(ctx, locationId, suggestions);
        created = suggestions.filter((s) => s.taskId).length;
      }
      const sourceLog = [
        ...result.sources.map((s) => ({ type: s.name, id: s.id })),
        ...legacy.map((topic) => ({ type: topic })),
      ];
      await finish(ctx, id, requestOutcome(result.outcome), result.usage, sourceLog, created);
      return {
        status: "success",
        message: "",
        data: {
          kind: "copilot",
          outcome: "answered",
          mode: result.mode === "live" && !result.fallback ? "live" : "practice",
          paragraphs: extra.paragraphs,
          sections: extra.sections,
          sources: [...core.sources, ...extra.sources],
          suggestions,
          automation,
          statements: core.statements,
          fallback: core.fallback,
        } satisfies Answer,
      };
    },
  );
}

/** Today's operational briefing from the AI Core's tools (deterministic, no AI service). */
export async function getBriefing(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(
    fd,
    { namespace: NS, module: "assistant", permissions: ["assistant.copilot"], revalidate: false },
    async (ctx) => {
      const { current } = await getCurrentProperty(ctx.ws);
      const { automation } = await settingsFor(ctx);
      const result = await dailyBriefing(
        await copilotDeps(ctx, current, automation, londonToday()),
      );
      if (result.refusal) throw new ActionError(result.refusal);
      const core = await coreAnswerParts(ctx.base, result);
      return {
        status: "success",
        message: "",
        data: {
          kind: "copilot",
          outcome: "answered",
          mode: "practice",
          paragraphs: [],
          sections: [],
          sources: core.sources,
          suggestions: [],
          automation: "suggest",
          statements: core.statements,
          fallback: false,
        } satisfies Answer,
      };
    },
  );
}

/** Creates assistant tasks for the person asking, skipping ones they already have open. */
async function createOwnTasks(
  ctx: ActionContext,
  locationId: string | null,
  suggestions: Suggestion[],
) {
  const { ws, supabase } = ctx;
  const { data: existing } = await loaded(
    supabase
      .from("tasks")
      .select("title")
      .eq("organisation_id", ws.organisation.id)
      .eq("assignee_id", ws.user.id)
      .eq("source_type", "assistant")
      .eq("status", "open")
      .limit(200),
  );
  const have = new Set((existing ?? []).map((x) => x.title));
  const out: Suggestion[] = [];
  for (const s of suggestions) {
    if (have.has(s.title)) {
      out.push({ ...s, taskId: null });
      continue;
    }
    const { data, error } = await supabase
      .from("tasks")
      .insert({
        organisation_id: ws.organisation.id,
        location_id: locationId,
        title: s.title,
        description: s.detail,
        assignee_id: ws.user.id,
        source_type: "assistant",
      })
      .select("id")
      .single();
    out.push({ ...s, taskId: error ? null : data.id });
  }
  return out;
}

const taskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  detail: z.string().trim().max(2000).optional(),
});

/** "Draft" level: the manager creates a suggested task for themselves. */
export async function createSuggestedTask(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, { namespace: NS, module: "assistant" }, async (ctx) => {
    const { ws, supabase, t } = ctx;
    if (!ws.enabledModules.has("tasks") || !can(ws, "assistant.copilot")) {
      throw new ActionError(t("errors.tasksOff"));
    }
    const parsed = taskSchema.safeParse({
      title: fd.get("title"),
      detail: fd.get("detail") || undefined,
    });
    if (!parsed.success) return invalidInput();
    const { current } = await getCurrentProperty(ws);
    const { data, error } = await supabase
      .from("tasks")
      .insert({
        organisation_id: ws.organisation.id,
        location_id: current?.id ?? null,
        title: parsed.data.title,
        description: parsed.data.detail ?? null,
        assignee_id: ws.user.id,
        source_type: "assistant",
      })
      .select("id")
      .single();
    if (error) await throwDbError(error);
    return { message: t("taskCreated"), data: { taskId: data!.id } };
  });
}

const settingsSchema = z.object({
  mode: z.enum(MODES),
  automation: z.enum(AUTOMATION_LEVELS),
  limit: z.coerce.number().int().min(0).max(100000),
});

export async function saveAssistantSettings(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(
    fd,
    { namespace: NS, module: "assistant", permissions: ["assistant.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = settingsSchema.safeParse({
        mode: fd.get("mode"),
        automation: fd.get("automation"),
        limit: fd.get("limit"),
      });
      if (!parsed.success) return invalidInput();
      if (parsed.data.mode === "live" && !isLiveConfigured()) {
        throw new ActionError(t("settings.liveNotConnected"));
      }
      const { error } = await supabase.rpc("ai_save_settings", {
        p_organisation_id: ws.organisation.id,
        p_mode: parsed.data.mode,
        p_automation_level: parsed.data.automation,
        p_monthly_limit: parsed.data.limit,
      });
      if (error) await throwDbError(error);
    },
  );
}
