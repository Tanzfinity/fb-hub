"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import type { ActionResult } from "@/core/action-result";
import { liveAvailable, runSecret } from "@/core/ai/flags";
import { AiGateway } from "@/core/ai/gateway";
import { AnthropicProvider } from "@/core/ai/providers/anthropic";
import { requireUser } from "@/core/auth";
import { uuidSchema } from "@/core/schemas";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import {
  candidateDecisionSchema,
  candidateSchema,
  factsSchema,
  verifySchema,
} from "@/modules/regulatory/admin-schemas";
import { analyseWaiting, type Rpc } from "@/modules/regulatory/analysis/run";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type T = (k: string, values?: Record<string, string | number>) => string;

class Invalid extends Error {}

/**
 * Console actions for the shared Library. The database is the real check: every reg_admin_* write needs a
 * platform admin with a two-step sign-in (aal2) and refuses otherwise with 42501.
 */
async function asRegAdmin(
  fn: (supabase: Supabase, t: T) => Promise<string>,
): Promise<ActionResult> {
  const t = (await getTranslations("platformAdmin.regulatory.messages")) as unknown as T;
  await requireUser("/admin/regulatory");
  const supabase = await createClient();
  const { data: admin } = await loaded(supabase.rpc("am_platform_admin"));
  if (!admin) return { status: "error", message: t("forbidden"), at: Date.now() };
  try {
    const message = await fn(supabase, t);
    revalidatePath("/admin/regulatory", "layout");
    return { status: "success", message, at: Date.now() };
  } catch (e) {
    const message = e instanceof Invalid ? e.message : t("generic");
    return { status: "error", message, at: Date.now() };
  }
}

function dbError(error: { code?: string } | null, t: T) {
  if (!error) return;
  if (error.code === "42501") throw new Invalid(t("twoStep"));
  throw new Invalid(t("generic"));
}

function facts(fd: FormData, t: T) {
  const parsed = factsSchema.safeParse({
    docType: fd.get("docType"),
    effectiveFrom: fd.get("effectiveFrom") ?? "",
    jurisdictions: fd.getAll("jurisdictions"),
    categories: fd.getAll("categories"),
    areas: fd.getAll("areas"),
  });
  if (!parsed.success) throw new Invalid(t("invalidFacts"));
  return parsed.data;
}

export async function verifyVersion(_: ActionResult, fd: FormData) {
  return asRegAdmin(async (supabase, t) => {
    const input = verifySchema.safeParse({
      versionId: fd.get("versionId"),
      decision: fd.get("decision"),
      notes: fd.get("notes") ?? undefined,
    });
    if (!input.success) throw new Invalid(t("invalidDecision"));
    const { error } = await supabase.rpc("reg_admin_verify", {
      p_version: input.data.versionId,
      p_decision: input.data.decision,
      p_facts: facts(fd, t),
      p_notes: input.data.notes,
    });
    dbError(error, t);
    return t(`decided.${input.data.decision}`);
  });
}

export async function saveItemFacts(_: ActionResult, fd: FormData) {
  return asRegAdmin(async (supabase, t) => {
    const item = uuidSchema.safeParse(fd.get("itemId"));
    if (!item.success) throw new Invalid(t("generic"));
    const { error } = await supabase.rpc("reg_admin_item_facts", {
      p_item: item.data,
      p_facts: facts(fd, t),
    });
    dbError(error, t);
    return t("factsSaved");
  });
}

export async function addCandidate(_: ActionResult, fd: FormData) {
  return asRegAdmin(async (supabase, t) => {
    const input = candidateSchema.safeParse({
      title: fd.get("title"),
      officialUrl: fd.get("officialUrl"),
      authority: fd.get("authority"),
      docType: fd.get("docType"),
      category: fd.get("category"),
      nations: fd.getAll("nations"),
      relevance: fd.get("relevance"),
      evidence: fd.get("evidence"),
    });
    if (!input.success) throw new Invalid(t("invalidCandidate"));
    const c = input.data;
    const { error } = await supabase.rpc("reg_admin_candidate_add", {
      p_candidate: {
        title: c.title,
        official_url: c.officialUrl,
        authority: c.authority,
        doc_type: c.docType,
        category: c.category,
        nations: c.nations,
        relevance: c.relevance,
        evidence: c.evidence,
      },
    });
    if (error?.code === "23505") throw new Invalid(t("candidateExists"));
    dbError(error, t);
    return t("candidateAdded");
  });
}

export async function decideCandidate(_: ActionResult, fd: FormData) {
  return asRegAdmin(async (supabase, t) => {
    const input = candidateDecisionSchema.safeParse({
      candidateId: fd.get("candidateId"),
      decision: fd.get("decision"),
      note: fd.get("note") ?? undefined,
    });
    if (!input.success) throw new Invalid(t("invalidDecision"));
    const { error } = await supabase.rpc("reg_admin_candidate_decide", {
      p_candidate: input.data.candidateId,
      p_decision: input.data.decision,
      p_note: input.data.note,
    });
    dbError(error, t);
    return t(input.data.decision === "approved" ? "candidateApproved" : "candidateRejected");
  });
}

export async function setSourceEnabled(_: ActionResult, fd: FormData) {
  return asRegAdmin(async (supabase, t) => {
    const source = uuidSchema.safeParse(fd.get("sourceId"));
    if (!source.success) throw new Invalid(t("generic"));
    const on = fd.get("on") === "1";
    const { error } = await supabase.rpc("reg_admin_source_enable", {
      p_source: source.data,
      p_on: on,
    });
    dbError(error, t);
    return t(on ? "sourceOn" : "sourceOff");
  });
}

/** Queues one check of a source now (allowed before it is switched on; never switches it on). */
export async function testSource(_: ActionResult, fd: FormData) {
  return asRegAdmin(async (supabase, t) => {
    const source = uuidSchema.safeParse(fd.get("sourceId"));
    if (!source.success) throw new Invalid(t("generic"));
    const { error } = await supabase.rpc("reg_admin_test_source", { p_source: source.data });
    dbError(error, t);
    return t("testQueued");
  });
}

/** Live explanations cost money and take time, so a press explains at most this many versions. */
const LIVE_PER_PRESS = 3;
const PRACTICE_PER_PRESS = 10;

/**
 * Explains the versions waiting for an explanation. Live only when the AI Core live switches are on and
 * the platform budget for regulatory analysis is above 0; the database checks the proof and the budget
 * again on every record. Otherwise the free practice explainer runs.
 */
export async function analyseWaitingVersions(): Promise<ActionResult> {
  return asRegAdmin(async (supabase, t) => {
    const status = await supabase.rpc("reg_admin_ai_status");
    dbError(status.error, t);
    const budget = Number((status.data as { budget_pence?: number } | null)?.budget_pence ?? 0);
    const secret = runSecret();
    const live = liveAvailable() && budget > 0 && secret !== null;
    const rpc = ((fn: string, args: Record<string, unknown>) =>
      supabase.rpc(fn as never, args as never)) as unknown as Rpc;
    let result;
    try {
      result = await analyseWaiting(
        {
          rpc,
          live: live
            ? { gateway: () => new AiGateway(new AnthropicProvider()), proof: secret }
            : null,
        },
        live ? LIVE_PER_PRESS : PRACTICE_PER_PRESS,
      );
    } catch (e) {
      if ((e as { code?: string }).code === "42501") throw new Invalid(t("twoStep"));
      throw e;
    }
    const line = t("analysed", { recorded: result.recorded, failed: result.failed });
    return result.stoppedForBudget ? `${line} ${t("analysedBudget")}` : line;
  });
}
