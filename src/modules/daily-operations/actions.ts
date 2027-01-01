"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  isNextControlFlow,
  runAction,
  throwDbError,
} from "@/core/server-action";
import { getWorkspace, requirePermission } from "@/core/tenancy";
import { ForbiddenError } from "@/core/permissions";
import { uuidSchema } from "@/core/schemas";
import { londonToday } from "@/core/time";
import { safeReturnTo } from "./return-to";
import { checklistTemplateSchema, responseSchema, type ResponseInput } from "./schemas";

const NS = "checklists";

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export async function saveChecklistTemplate(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "daily_operations", permissions: ["checklists.manage"] },
    async ({ ws, supabase, t, base }) => {
      let payload: unknown;
      try {
        payload = JSON.parse(String(fd.get("payload") ?? ""));
      } catch {
        return invalidInput();
      }
      const parsed = checklistTemplateSchema.safeParse(payload);
      if (!parsed.success) {
        const issue = parsed.error.issues[0]?.message ?? "";
        const known = ["name", "weekdays", "items", "label", "range", "number"];
        throw new ActionError(t(`builder.errors.${known.includes(issue) ? issue : "generic"}`));
      }
      const d = parsed.data;
      const { data: templateId, error } = await supabase.rpc("save_checklist_template", {
        p_organisation_id: ws.organisation.id,
        p_template_id: d.templateId,
        p_location_id: d.locationId,
        p_name: d.name,
        p_description: d.description || null,
        p_category: d.category,
        p_frequency: d.frequency,
        p_weekdays: d.frequency === "weekly" ? d.weekdays : [1, 2, 3, 4, 5, 6, 7],
        p_due_time: d.frequency === "on_demand" ? null : d.dueTime,
        p_items: d.items,
        p_department_id: d.departmentId,
        p_seen: d.seen,
      });
      if (error) await throwDbError(error);
      destination = `${base}/checklists/templates?saved=${templateId}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function archiveChecklistTemplate(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "daily_operations", permissions: ["checklists.manage"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("templateId"));
      if (!id.success) return invalidInput();
      const archive = fd.get("archive") !== "false";
      const { data, error } = await supabase
        .from("checklist_templates")
        .update({ archived_at: archive ? new Date().toISOString() : null })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      // No row: the checklist belongs to a department or property they do not run.
      if (!data?.length) throw new ActionError(t("notYours"));
      return { message: archive ? t("archived") : t("restored") };
    },
  );
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

/** Starts (or resumes) today's run of a checklist at a location, then opens it. */
export async function startRun(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "daily_operations", permissions: ["checklists.complete"] },
    async ({ ws, supabase, base }) => {
      const templateId = uuidSchema.safeParse(fd.get("templateId"));
      const locationId = uuidSchema.safeParse(fd.get("locationId"));
      if (!templateId.success || !locationId.success) return invalidInput();
      const scheduled = fd.get("scheduled") !== "false";
      const today = londonToday();

      if (scheduled) {
        const { data: existing } = await loaded(
          supabase
            .from("checklist_runs")
            .select("id")
            .eq("template_id", templateId.data)
            .eq("location_id", locationId.data)
            .eq("run_date", today)
            .eq("is_scheduled", true)
            .maybeSingle(),
        );
        if (existing) {
          destination = `${base}/checklists/runs/${existing.id}`;
          return;
        }
      }

      const { data: template } = await loaded(
        supabase
          .from("checklist_templates")
          .select("current_version_id, archived_at")
          .eq("id", templateId.data)
          .maybeSingle(),
      );
      if (!template?.current_version_id || template.archived_at) return invalidInput();

      const { data: run, error } = await supabase
        .from("checklist_runs")
        .insert({
          organisation_id: ws.organisation.id,
          location_id: locationId.data,
          template_id: templateId.data,
          version_id: template.current_version_id,
          run_date: today,
          is_scheduled: scheduled,
        })
        .select("id")
        .single();
      if (error?.code === "23505" && scheduled) {
        // Someone else started today's run at the same moment: open theirs.
        const { data: existing } = await loaded(
          supabase
            .from("checklist_runs")
            .select("id")
            .eq("template_id", templateId.data)
            .eq("location_id", locationId.data)
            .eq("run_date", today)
            .eq("is_scheduled", true)
            .maybeSingle(),
        );
        if (existing) {
          destination = `${base}/checklists/runs/${existing.id}`;
          return;
        }
      }
      if (error) await throwDbError(error);
      destination = `${base}/checklists/runs/${run!.id}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export type RecordResult =
  { ok: true; outOfRange: boolean } | { ok: false; error: string; retry?: boolean };

/**
 * Records one answer. Called directly from the checklist runner, including when
 * replaying answers saved offline. Idempotent on clientId.
 */
export async function recordResponse(input: ResponseInput): Promise<RecordResult> {
  const [t, common] = await Promise.all([getTranslations(NS), getTranslations("actions")]);
  const parsed = responseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: t("runner.errors.invalid") };
  const r = parsed.data;
  try {
    const ws = await getWorkspace(r.orgSlug);
    if (!ws.enabledModules.has("daily_operations"))
      return { ok: false, error: t("runner.errors.moduleOff") };
    requirePermission(ws, "checklists.complete");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("checklist_responses")
      .insert({
        client_id: r.clientId,
        organisation_id: ws.organisation.id,
        run_id: r.runId,
        item_id: r.itemId,
        value_bool: r.valueBool ?? null,
        value_text: r.valueText ?? null,
        value_number: r.valueNumber ?? null,
        photo_path: r.photoPath ?? null,
        comment: r.comment ?? null,
        responded_at: r.respondedAt,
      })
      .select("is_out_of_range")
      .single();
    if (error) {
      // Already received (offline retry): report the stored answer's range check.
      if (error.code === "23505") {
        const { data: stored } = await loaded(
          supabase
            .from("checklist_responses")
            .select("is_out_of_range")
            .eq("organisation_id", ws.organisation.id)
            .eq("client_id", r.clientId)
            .maybeSingle(),
        );
        return { ok: true, outOfRange: stored?.is_out_of_range ?? false };
      }
      if (error.code === "P0001") return { ok: false, error: error.message };
      // Refused for good: a retry would hold up every answer behind it.
      if (error.code === "42501") return { ok: false, error: common("forbidden") };
      if (["22P02", "23503", "23514"].includes(error.code))
        return { ok: false, error: t("runner.errors.invalid") };
      // Timeouts and lost connections pass: an offline queue keeps the answer.
      return { ok: false, error: t("runner.errors.save"), retry: true };
    }
    return { ok: true, outOfRange: data.is_out_of_range };
  } catch (error) {
    if (isNextControlFlow(error)) throw error;
    if (error instanceof ForbiddenError) return { ok: false, error: common("forbidden") };
    return { ok: false, error: t("runner.errors.save"), retry: true };
  }
}

export async function completeRun(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "daily_operations", permissions: ["checklists.complete"] },
    async ({ ws, supabase, base }) => {
      const runId = uuidSchema.safeParse(fd.get("runId"));
      if (!runId.success) return invalidInput();
      const { data, error } = await supabase
        .from("checklist_runs")
        .update({ status: "completed" })
        .eq("id", runId.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      // A page that embeds the runner (a room's cleaning checklist) can ask to come back to
      // itself; only a plain path inside this workspace is accepted.
      destination =
        safeReturnTo(String(fd.get("returnTo") ?? ""), base) ??
        `${base}/checklists/runs/${runId.data}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

// ---------------------------------------------------------------------------
// Corrective actions
// ---------------------------------------------------------------------------

export async function resolveCorrectiveAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, permissions: ["actions.resolve"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("actionId"));
      const resolution = String(fd.get("resolution") ?? "").trim();
      if (!id.success) return invalidInput();
      if (resolution.length < 3) throw new ActionError(t("actions.resolutionRequired"));
      const { data, error } = await supabase
        .from("corrective_actions")
        .update({ status: "resolved", resolution: resolution.slice(0, 2000) })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      return { message: t("actions.resolved") };
    },
  );
}

// ---------------------------------------------------------------------------
// Countersign (manager check of a completed checklist)
// ---------------------------------------------------------------------------

export async function countersignChecklist(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "daily_operations", permissions: ["checklists.manage"] },
    async ({ ws, supabase, t }) => {
      const runId = uuidSchema.safeParse(fd.get("runId"));
      const note = String(fd.get("note") ?? "").trim();
      if (!runId.success || note.length > 500) return invalidInput();
      const { error } = await supabase.from("checklist_verifications").insert({
        organisation_id: ws.organisation.id,
        run_id: runId.data,
        note: note || null,
      });
      if (error?.code === "23505") throw new ActionError(t("countersign.already"));
      if (error) await throwDbError(error);
      return { message: t("countersign.done") };
    },
  );
}
