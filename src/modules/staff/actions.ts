"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";
import { londonToday } from "@/core/time";
import { certificateDatesProblem } from "./certificates";
import type { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { EMPLOYMENT_TYPES, SKILL_LEVELS, SUGGESTED_ONBOARDING_STEPS } from "./constants";

const NS = "staff";
const MODULE = { namespace: NS, module: "staff" as const };
const MANAGE = { ...MODULE, permissions: ["staff.manage" as const] };

const optionalDate = z.union([z.iso.date(), z.literal("")]).default("");
const text = (max: number) => z.string().trim().max(max).default("");

const profileSchema = z.object({
  membershipId: z.uuid(),
  jobTitle: text(80),
  employmentType: z.union([z.enum(EMPLOYMENT_TYPES), z.literal("")]).default(""),
  startDate: optionalDate,
  apprenticeshipStart: optionalDate,
  phone: text(30),
  notes: text(2000),
});

export async function saveStaffProfile(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase }) => {
    const parsed = profileSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const fields = {
      job_title: d.jobTitle || null,
      employment_type: d.employmentType || null,
      start_date: d.startDate || null,
      // Only apprentices have an apprenticeship start (used by the minimum wage check).
      apprenticeship_start:
        d.employmentType === "apprentice" ? d.apprenticeshipStart || null : null,
      phone: d.phone || null,
      notes: d.notes || null,
    };
    // Update first; insert only if there is no profile yet. (An upsert would also
    // try to update the key columns, which are deliberately not updatable.)
    const { data: updated, error: updateError } = await supabase
      .from("staff_profiles")
      .update(fields)
      .eq("membership_id", d.membershipId)
      .eq("organisation_id", ws.organisation.id)
      .select("membership_id");
    if (updateError) await throwDbError(updateError);
    if (updated?.length) return;
    const { error } = await supabase.from("staff_profiles").insert({
      membership_id: d.membershipId,
      organisation_id: ws.organisation.id,
      ...fields,
    });
    if (error) await throwDbError(error);
  });
}

export async function toggleOnboardingStep(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    const stepId = uuidSchema.safeParse(fd.get("stepId"));
    if (!membershipId.success || !stepId.success) return invalidInput();
    if (fd.get("done") === "true") {
      const { error } = await supabase
        .from("onboarding_progress")
        .delete()
        .eq("membership_id", membershipId.data)
        .eq("step_id", stepId.data)
        .eq("organisation_id", ws.organisation.id);
      if (error) await throwDbError(error);
      return { message: t("onboarding.undone") };
    }
    const { error } = await supabase.from("onboarding_progress").insert({
      organisation_id: ws.organisation.id,
      membership_id: membershipId.data,
      step_id: stepId.data,
    });
    if (error && error.code !== "23505") await throwDbError(error);
    return { message: t("onboarding.done") };
  });
}

/** Highest step position used so far (archived steps included), so new steps go last. */
async function lastOnboardingPosition(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
): Promise<number> {
  const { data } = await loaded(
    supabase
      .from("onboarding_steps")
      .select("position")
      .eq("organisation_id", orgId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  return data?.position ?? 0;
}

export async function addOnboardingStep(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const title = String(fd.get("title") ?? "").trim();
    if (title.length < 2 || title.length > 120) throw new ActionError(t("errors.stepTitle"));
    const position = (await lastOnboardingPosition(supabase, ws.organisation.id)) + 1;
    const { error } = await supabase
      .from("onboarding_steps")
      .insert({ organisation_id: ws.organisation.id, title, position });
    if (error) await throwDbError(error);
  });
}

export async function addSuggestedOnboardingSteps(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const { data: existing } = await loaded(
      supabase
        .from("onboarding_steps")
        .select("title")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null),
    );
    const have = new Set((existing ?? []).map((s) => s.title));
    const titles = SUGGESTED_ONBOARDING_STEPS.map((k) => t(`onboarding.suggested.${k}`)).filter(
      (title) => !have.has(title),
    );
    if (titles.length === 0) return { message: t("onboarding.suggestedAlready") };
    const start = (await lastOnboardingPosition(supabase, ws.organisation.id)) + 1;
    const { error } = await supabase.from("onboarding_steps").insert(
      titles.map((title, i) => ({
        organisation_id: ws.organisation.id,
        title,
        position: start + i,
      })),
    );
    if (error) await throwDbError(error);
  });
}

export async function archiveOnboardingStep(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase }) => {
    const id = uuidSchema.safeParse(fd.get("stepId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("onboarding_steps")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
  });
}

const certificateSchema = z.object({
  membershipId: z.uuid(),
  name: z.string().trim().min(2).max(120),
  issuer: text(120),
  issuedOn: optionalDate,
  expiresOn: optionalDate,
  /** Optional link to a qualification type (competency compliance). */
  qualificationTypeId: z.union([z.uuid(), z.literal("")]).default(""),
});

export async function addCertificate(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = certificateSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) throw new ActionError(t("errors.certificate"));
    const d = parsed.data;
    const dates = certificateDatesProblem(d.issuedOn, d.expiresOn, londonToday());
    if (dates) throw new ActionError(t(`errors.${dates}`));
    const { error } = await supabase.from("certificates").insert({
      organisation_id: ws.organisation.id,
      membership_id: d.membershipId,
      name: d.name,
      issuer: d.issuer || null,
      issued_on: d.issuedOn || null,
      expires_on: d.expiresOn || null,
      qualification_type_id: d.qualificationTypeId || null,
    });
    if (error) await throwDbError(error);
    return { message: t("certificates.added") };
  });
}

export async function deleteCertificate(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("certificateId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("certificates")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("certificates.removed") };
  });
}

// Courses and qualifications set for a person (records only, no course content) -------------

const assignedQualificationSchema = z.object({
  membershipId: z.uuid(),
  /** May be left empty when a qualification type is chosen: the type's name is used. */
  name: text(120),
  provider: text(120),
  dueOn: optionalDate,
  notes: text(1000),
  qualificationTypeId: z.union([z.uuid(), z.literal("")]).default(""),
});

/** Adds a course or qualification the person must do (staff managers only; RLS checks scope). */
export async function addAssignedQualification(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = assignedQualificationSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) throw new ActionError(t("errors.assignedQualification"));
    const d = parsed.data;
    let name = d.name;
    if (!name && d.qualificationTypeId) {
      const { data: type, error } = await supabase
        .from("qualification_types")
        .select("name")
        .eq("id", d.qualificationTypeId)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle();
      if (error) await throwDbError(error);
      name = type?.name ?? "";
    }
    if (name.length < 2) throw new ActionError(t("errors.assignedQualification"));
    const { error } = await supabase.from("assigned_qualifications").insert({
      organisation_id: ws.organisation.id,
      membership_id: d.membershipId,
      name,
      provider: d.provider || null,
      due_on: d.dueOn || null,
      notes: d.notes || null,
      qualification_type_id: d.qualificationTypeId || null,
    });
    if (error) await throwDbError(error);
    return { message: t("assigned.added") };
  });
}

const completeAssignedSchema = z.object({
  assignmentId: z.uuid(),
  name: text(120),
  issuer: text(120),
  issuedOn: optionalDate,
  expiresOn: optionalDate,
});

/**
 * Records the certificate for a course or qualification and marks it done, in one database step
 * (public.complete_assigned_qualification). An empty name or issuer takes the record's own.
 */
export async function completeAssignedQualification(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ supabase, t }) => {
    const parsed = completeAssignedSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) throw new ActionError(t("errors.certificate"));
    const d = parsed.data;
    if (d.name && d.name.length < 2) throw new ActionError(t("errors.certificate"));
    const dates = certificateDatesProblem(d.issuedOn, d.expiresOn, londonToday());
    if (dates) throw new ActionError(t(`errors.${dates}`));
    const { error } = await supabase.rpc("complete_assigned_qualification", {
      p_id: d.assignmentId,
      p_name: d.name || null,
      p_issuer: d.issuer || null,
      p_issued_on: d.issuedOn || null,
      p_expires_on: d.expiresOn || null,
    });
    if (error?.code === "P0002") return invalidInput();
    if (error) await throwDbError(error);
    return { message: t("assigned.completed") };
  });
}

/** Removes a course or qualification from the person's list (its certificate, if any, stays). */
export async function deleteAssignedQualification(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("assignmentId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("assigned_qualifications")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("assigned.removed") };
  });
}

/** Refuses a name another skill in the matrix already has, whatever the capitals. */
async function skillNameFree(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organisationId: string,
  name: string,
  t: (key: string, values: { name: string }) => string,
  ownId?: string,
) {
  const { data, error } = await supabase
    .from("skills")
    .select("id, name")
    .eq("organisation_id", organisationId)
    .is("archived_at", null);
  if (error) await throwDbError(error);
  const same = data?.find((s) => s.id !== ownId && s.name.toLowerCase() === name.toLowerCase());
  if (same) throw new ActionError(t("errors.skillExists", { name: same.name }));
}

export async function addSkill(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const name = String(fd.get("name") ?? "").trim();
    if (name.length < 2 || name.length > 80) throw new ActionError(t("errors.skillName"));
    await skillNameFree(supabase, ws.organisation.id, name, t);
    const { error } = await supabase
      .from("skills")
      .insert({ organisation_id: ws.organisation.id, name });
    if (error) await throwDbError(error);
  });
}

const skillIdSchema = z.object({ skillId: z.uuid() });

/** Renames a skill in this business. Levels stay attached to the skill, so nobody loses theirs. */
export async function renameSkill(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = skillIdSchema.safeParse({ skillId: fd.get("skillId") });
    if (!parsed.success) return invalidInput();
    const name = String(fd.get("name") ?? "").trim();
    if (name.length < 2 || name.length > 80) throw new ActionError(t("errors.skillName"));
    await skillNameFree(supabase, ws.organisation.id, name, t, parsed.data.skillId);
    const { data, error } = await supabase
      .from("skills")
      .update({ name })
      .eq("id", parsed.data.skillId)
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("skills.renamed") };
  });
}

/**
 * Removes a skill from the matrix by archiving it (never deleting): people's past levels and
 * any shift that already asks for it are kept.
 */
export async function removeSkill(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = skillIdSchema.safeParse({ skillId: fd.get("skillId") });
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase
      .from("skills")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", parsed.data.skillId)
      .eq("organisation_id", ws.organisation.id)
      .is("archived_at", null)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("skills.removed") };
  });
}

export async function setStaffSkill(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase }) => {
    const membershipId = uuidSchema.safeParse(fd.get("membershipId"));
    const skillId = uuidSchema.safeParse(fd.get("skillId"));
    const level = z.enum([...SKILL_LEVELS, "none"]).safeParse(fd.get("level"));
    if (!membershipId.success || !skillId.success || !level.success) return invalidInput();
    if (level.data === "none") {
      const { error } = await supabase
        .from("staff_skills")
        .delete()
        .eq("membership_id", membershipId.data)
        .eq("skill_id", skillId.data)
        .eq("organisation_id", ws.organisation.id);
      if (error) await throwDbError(error);
      return;
    }
    const { data: updated, error: updateError } = await supabase
      .from("staff_skills")
      .update({ level: level.data })
      .eq("membership_id", membershipId.data)
      .eq("skill_id", skillId.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (updateError) await throwDbError(updateError);
    if (updated?.length) return;
    const { error } = await supabase.from("staff_skills").insert({
      organisation_id: ws.organisation.id,
      membership_id: membershipId.data,
      skill_id: skillId.data,
      level: level.data,
    });
    if (error) await throwDbError(error);
  });
}
