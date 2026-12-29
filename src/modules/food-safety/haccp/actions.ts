"use server";

import { CHANGE_KINDS } from "@/modules/food-safety/haccp/change-kinds";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type ActionContext,
  type Translate,
} from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";
import { draftSaveErrors, draftSchema, validateDraft } from "./draft";
import { NATIONS } from "./nation";
import { cateringTemplate, translateDraft } from "./template";
import { loaded } from "@/lib/supabase/loaded";

const MANAGE = {
  namespace: "foodSafety",
  module: "food_safety" as const,
  permissions: ["food_safety.manage" as const],
};

/** The database's short error codes, turned into sentences (keys under foodSafety). */
const CODES: Record<string, string> = {
  version_not_draft: "haccp.errors.versionNotDraft",
  plan_exists: "haccp.errors.planExists",
  no_steps: "haccp.errors.noSteps",
  ccp_incomplete: "haccp.errors.ccpIncomplete",
  invalid_review_date: "haccp.errors.reviewDate",
  invalid_draft: "haccp.errors.invalid",
  invalid_link: "haccp.errors.invalidLink",
  no_published_version: "haccp.errors.noPublished",
  invalid_nation: "haccp.errors.invalid",
  invalid_change_kind: "haccp.errors.invalid",
};
async function dbError(error: PostgrestError, t: Translate): Promise<never> {
  const key = error.code === "P0001" ? CODES[error.message] : undefined;
  if (key) throw new ActionError(t(key));
  if (error.code === "42501") throw new ActionError(t("setup.refused"));
  return throwDbError(error);
}

// Start ---------------------------------------------------------------------------------------

/** Starts a property's plan from the catering template for its nation, then opens the builder. */
export async function startPlan(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(fd, MANAGE, async ({ ws, supabase, t, base }) => {
    const location = uuidSchema.safeParse(fd.get("locationId"));
    const nation = z.enum(NATIONS).safeParse(fd.get("nation"));
    if (!location.success) return invalidInput();
    if (!nation.success) throw new ActionError(t("haccp.errors.nation"));
    const draft = translateDraft(cateringTemplate(nation.data), (key) => t(key));
    const { data: versionId, error } = await supabase.rpc("fs_haccp_start", {
      p_org: ws.organisation.id,
      p_location: location.data,
      p_nation: nation.data,
      p_draft: draft,
    });
    if (error) await dbError(error, t);
    const { data: version } = await loaded(
      supabase
        .from("fs_haccp_versions")
        .select("plan_id")
        .eq("organisation_id", ws.organisation.id)
        .eq("id", versionId as string)
        .maybeSingle(),
    );
    if (version) destination = `${base}/food-safety/haccp/${version.plan_id}/edit`;
    return { message: t("haccp.started") };
  });
  if (destination && result.status === "success") redirect(destination);
  return result;
}

// Draft ---------------------------------------------------------------------------------------

const draftInput = z.object({
  orgSlug: z.string().min(1).max(80),
  versionId: z.uuid(),
  // Missing on a page opened before this check: the database says it is out of date.
  seen: z.iso.datetime({ offset: true }).nullable().default(null),
  draft: draftSchema,
});

async function writeDraft(
  ctx: Pick<ActionContext, "ws" | "supabase" | "t">,
  versionId: string,
  draft: z.infer<typeof draftSchema>,
  seen: string | null,
): Promise<string> {
  const errors = draftSaveErrors(draft);
  if (errors.length) throw new ActionError(ctx.t(errors[0].key));
  const { data, error } = await ctx.supabase.rpc("fs_haccp_save_draft", {
    p_org: ctx.ws.organisation.id,
    p_version: versionId,
    p_draft: draft,
    p_seen: seen,
  });
  if (error) await dbError(error, ctx.t);
  return data as string;
}

/** `seen`: when the draft was saved, for the builder's next save. */
type DraftResult = ActionResult & { seen?: string };

/** Saves the builder's draft (an unfinished CCP can be saved; publishing checks it). */
export async function saveDraft(input: z.input<typeof draftInput>): Promise<DraftResult> {
  const parsed = draftInput.safeParse(input);
  return runAction({ orgSlug: input?.orgSlug ?? "" }, MANAGE, async (ctx) => {
    if (!parsed.success) return invalidInput();
    const { versionId, draft, seen } = parsed.data;
    const saved = await writeDraft(ctx, versionId, draft, seen);
    return { message: ctx.t("haccp.saved"), seen: saved };
  });
}

const publishInput = draftInput.extend({
  reviewDueOn: z.union([z.literal(""), z.iso.date()]).transform((v) => v || null),
});

/**
 * Saves and publishes the draft as the new version, signed by the person publishing. The
 * previous version is kept, unchanged, as superseded.
 */
export async function publishVersion(input: z.input<typeof publishInput>): Promise<DraftResult> {
  const parsed = publishInput.safeParse(input);
  return runAction({ orgSlug: input?.orgSlug ?? "" }, MANAGE, async (ctx) => {
    if (!parsed.success) return invalidInput();
    const { versionId, draft, reviewDueOn, seen } = parsed.data;
    const check = validateDraft(draft);
    if (!check.ok) throw new ActionError(ctx.t(check.errors[0].key));
    const saved = await writeDraft(ctx, versionId, draft, seen);
    const { error } = await ctx.supabase.rpc("fs_haccp_publish", {
      p_org: ctx.ws.organisation.id,
      p_version: versionId,
      p_review_due_on: reviewDueOn,
      p_seen: saved,
    });
    if (error) {
      // The draft was saved even so: the builder needs its new time to be able to try again.
      const refused = await dbError(error, ctx.t).catch((e: Error) => e);
      if (!(refused instanceof ActionError)) throw refused;
      return { status: "error" as const, message: refused.message, seen: saved };
    }
    return { message: ctx.t("haccp.published") };
  });
}

/** Opens a new draft copied from the published version (or the existing draft, if any). */
export async function newDraft(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(fd, MANAGE, async ({ ws, supabase, t, base }) => {
    const plan = uuidSchema.safeParse(fd.get("planId"));
    if (!plan.success) return invalidInput();
    const { error } = await supabase.rpc("fs_haccp_new_draft", {
      p_org: ws.organisation.id,
      p_plan: plan.data,
    });
    if (error) await dbError(error, t);
    destination = `${base}/food-safety/haccp/${plan.data}/edit`;
  });
  if (destination && result.status === "success") redirect(destination);
  return result;
}

// Changes -------------------------------------------------------------------------------------

const changeSchema = z.object({
  planId: z.uuid(),
  kind: z.enum(CHANGE_KINDS),
  note: z.string().trim().max(500),
});

/** Records something that changed in the kitchen, so the plan is reviewed (Action Centre). */
export async function recordChange(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = changeSchema.safeParse({
      planId: fd.get("planId"),
      kind: fd.get("kind"),
      note: fd.get("note") ?? "",
    });
    if (!parsed.success) throw new ActionError(t("haccp.errors.change"));
    const { error } = await supabase.rpc("fs_haccp_record_change", {
      p_org: ws.organisation.id,
      p_plan: parsed.data.planId,
      p_kind: parsed.data.kind,
      p_note: parsed.data.note,
    });
    if (error) await dbError(error, t);
    return { message: t("haccp.changeRecorded") };
  });
}
