"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import { can } from "@/core/tenancy";
import {
  ACTION_STATUSES,
  ANSWER_RESULTS,
  AUDIT_CATEGORIES,
  AUDIT_FREQUENCIES,
  MAX_QUESTIONS,
  isOwnPhotoPath,
} from "./constants";

const NS = "audits";

/** Refused by the database: it is another team's audit or template, so say who can change it. */
async function auditError(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "42501") throw new ActionError(t("notYours.refused"));
  return throwDbError(error);
}

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || (typeof v === "string" && v.trim() === "") ? null : v;
const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
const optionalDate = z.preprocess(emptyToNull, z.iso.date().nullable());
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());

const questionSchema = z.object({
  section: z.string().trim().min(1).max(80),
  label: z.string().trim().min(2).max(300),
  guidance: optionalText(500),
  weight: z.coerce.number().int().min(1).max(10),
  critical: z.boolean(),
  photo_on_fail: z.boolean(),
});

const templateSchema = z.object({
  templateId: optionalUuid,
  // Missing on a page opened before this check: the database says it is out of date.
  seen: z.iso.datetime({ offset: true }).nullable().default(null),
  locationId: optionalUuid,
  name: z.string().trim().min(2).max(120),
  description: optionalText(1000),
  category: z.enum(AUDIT_CATEGORIES),
  passMark: z.coerce.number().int().min(0).max(100),
  frequency: z.enum(AUDIT_FREQUENCIES),
  questions: z.array(questionSchema).min(1).max(MAX_QUESTIONS),
});

/** Managers save a template; changed questions or pass mark publish a new version. */
export async function saveTemplate(input: { orgSlug: string } & z.input<typeof templateSchema>) {
  let destination: string | null = null;
  const result = await runAction(
    input,
    { namespace: NS, module: "audits", permissions: ["audits.manage"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = templateSchema.safeParse(input);
      if (!parsed.success) throw new ActionError(t("errors.template"));
      const d = parsed.data;
      const { data, error } = await supabase.rpc("au_save_template", {
        p_organisation_id: ws.organisation.id,
        p_template_id: d.templateId,
        p_location_id: d.locationId,
        p_name: d.name,
        p_description: d.description,
        p_category: d.category,
        p_pass_mark: d.passMark,
        p_frequency: d.frequency,
        p_questions: d.questions,
        p_seen: d.seen,
      });
      if (error) await auditError(error, t);
      destination = `${base}/audits/templates/${data}?saved=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function setTemplateArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "audits", permissions: ["audits.manage"] },
    async ({ supabase, t }) => {
      const parsed = z
        .object({ templateId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse({ templateId: fd.get("templateId"), archived: fd.get("archived") });
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("au_set_template_archived", {
        p_template: parsed.data.templateId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await auditError(error, t);
    },
  );
}

/** Start an audit (or carry on with the one this device already started). */
export async function startAudit(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "audits" },
    async ({ ws, supabase, base }) => {
      if (!can(ws, "audits.conduct") && !can(ws, "audits.manage")) return invalidInput();
      const parsed = z
        .object({ templateId: z.uuid(), locationId: z.uuid(), clientId: optionalUuid })
        .safeParse({
          templateId: fd.get("templateId"),
          locationId: fd.get("locationId"),
          clientId: fd.get("clientId"),
        });
      if (!parsed.success) return invalidInput();
      const { data, error } = await supabase.rpc("au_start_run", {
        p_template: parsed.data.templateId,
        p_location: parsed.data.locationId,
        p_client_id: parsed.data.clientId,
      });
      if (error) await throwDbError(error);
      destination = `${base}/audits/runs/${data}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

const answerSchema = z.object({
  runId: z.uuid(),
  questionId: z.uuid(),
  result: z.enum(ANSWER_RESULTS),
  note: optionalText(1000),
  photoPath: optionalText(300),
  actionOwner: optionalUuid,
  actionDueOn: optionalDate,
  clientId: z.uuid(),
  answeredAt: z.iso.datetime({ offset: true }),
});

/** Save one answer. Called from the audit screen; a retry with the same clientId does nothing. */
export async function recordAnswer(input: { orgSlug: string } & z.input<typeof answerSchema>) {
  return runAction(
    input,
    { namespace: NS, module: "audits", revalidate: false },
    async ({ ws, supabase }) => {
      const parsed = answerSchema.safeParse(input);
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      if (d.photoPath && !isOwnPhotoPath(d.photoPath, ws.organisation.id, ws.user.id)) {
        return invalidInput();
      }
      const { error } = await supabase.rpc("au_record_answer", {
        p_run: d.runId,
        p_question: d.questionId,
        p_result: d.result,
        p_note: d.note,
        p_photo_path: d.photoPath,
        p_action_owner: d.result === "fail" ? d.actionOwner : null,
        p_action_due_on: d.result === "fail" ? d.actionDueOn : null,
        p_client_id: d.clientId,
        p_answered_at: d.answeredAt,
      });
      if (error) await throwDbError(error);
    },
  );
}

export async function submitAudit(input: { orgSlug: string; runId: string; summary: string }) {
  let destination: string | null = null;
  const result = await runAction(
    input,
    { namespace: NS, module: "audits" },
    async ({ supabase, base }) => {
      const parsed = z.object({ runId: z.uuid(), summary: optionalText(2000) }).safeParse(input);
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("au_submit_run", {
        p_run: parsed.data.runId,
        p_summary: parsed.data.summary,
      });
      if (error) await throwDbError(error);
      destination = `${base}/audits/runs/${parsed.data.runId}?submitted=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function cancelAudit(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "audits" },
    async ({ supabase, t, base }) => {
      const parsed = z.uuid().safeParse(fd.get("runId"));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("au_cancel_run", { p_run: parsed.data });
      if (error) await auditError(error, t);
      destination = `${base}/audits`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function approveAudit(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "audits", permissions: ["audits.manage"] },
    async ({ supabase, t }) => {
      const parsed = z
        .object({ runId: z.uuid(), note: optionalText(1000) })
        .safeParse({ runId: fd.get("runId"), note: fd.get("note") });
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("au_approve_run", {
        p_run: parsed.data.runId,
        p_note: parsed.data.note,
      });
      if (error) await auditError(error, t);
    },
  );
}

/** Managers change who owns a corrective action and when it is due. */
export async function manageAction(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "audits", permissions: ["audits.manage"] },
    async ({ supabase, t }) => {
      const parsed = z
        .object({ actionId: z.uuid(), assignedTo: z.uuid(), dueOn: z.iso.date() })
        .safeParse({
          actionId: fd.get("actionId"),
          assignedTo: fd.get("assignedTo"),
          dueOn: fd.get("dueOn"),
        });
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("au_manage_action", {
        p_action: parsed.data.actionId,
        p_assigned_to: parsed.data.assignedTo,
        p_due_on: parsed.data.dueOn,
      });
      if (error) await auditError(error, t);
    },
  );
}

/** The owner (or a manager) marks an action done; managers cancel or reopen. */
export async function setActionStatus(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "audits" }, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        actionId: z.uuid(),
        status: z.enum(ACTION_STATUSES),
        note: optionalText(2000),
        photoPath: optionalText(300),
      })
      .safeParse({
        actionId: fd.get("actionId"),
        status: fd.get("status"),
        note: fd.get("note"),
        photoPath: fd.get("photoPath"),
      });
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    if (d.status !== "open" && (!d.note || d.note.length < 3)) {
      throw new ActionError(
        d.status === "done" ? t("errors.whatWasDone") : t("errors.cancelReason"),
      );
    }
    if (d.photoPath && !isOwnPhotoPath(d.photoPath, ws.organisation.id, ws.user.id)) {
      return invalidInput();
    }
    const { error } = await supabase.rpc("au_set_action_status", {
      p_action: d.actionId,
      p_status: d.status,
      p_note: d.note,
      p_photo_path: d.status === "done" ? d.photoPath : null,
    });
    if (error) await auditError(error, t);
  });
}
