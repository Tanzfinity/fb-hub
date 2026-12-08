"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { can } from "@/core/tenancy";

/**
 * Qualification types and required qualifications (competency compliance). Records of
 * qualifications obtained elsewhere only. RLS decides again: staff.manage, and a requirement
 * for the whole business needs all-department access (department managers: own departments).
 */
const MANAGE = {
  namespace: "competency",
  module: "staff" as const,
  permissions: ["staff.manage" as const],
};

const typeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(""),
});

export async function addQualificationType(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = typeSchema.safeParse({
      name: fd.get("name") ?? "",
      description: fd.get("description") ?? "",
    });
    if (!parsed.success) throw new ActionError(t("errors.typeName"));
    const { error } = await supabase.from("qualification_types").insert({
      organisation_id: ws.organisation.id,
      name: parsed.data.name,
      description: parsed.data.description || null,
    });
    if (error) await throwDbError(error);
    return { message: t("setup.typeAdded") };
  });
}

const archiveSchema = z.object({ typeId: z.uuid(), archive: z.enum(["true", "false"]) });

export async function setQualificationTypeArchived(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    // Archiving or restoring changes requirements across the business, so it needs every
    // department (RLS requires the same).
    if (!can(ws, "departments.access_all") && !can(ws, "locations.access_all"))
      throw new ActionError(t("errors.allDepartments"));
    const parsed = archiveSchema.safeParse({
      typeId: fd.get("typeId"),
      archive: fd.get("archive"),
    });
    if (!parsed.success) return invalidInput();
    const archive = parsed.data.archive === "true";
    const { data, error } = await supabase
      .from("qualification_types")
      .update({ archived_at: archive ? new Date().toISOString() : null })
      .eq("id", parsed.data.typeId)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t(archive ? "setup.typeArchived" : "setup.typeRestored") };
  });
}

const optionalUuid = z.union([z.uuid(), z.literal("")]).default("");
const requirementSchema = z.object({
  typeId: z.uuid(),
  roleId: optionalUuid,
  departmentId: optionalUuid,
});

export async function addQualificationRequirement(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = requirementSchema.safeParse({
      typeId: fd.get("typeId"),
      roleId: fd.get("roleId") ?? "",
      departmentId: fd.get("departmentId") ?? "",
    });
    if (!parsed.success) throw new ActionError(t("errors.requirement"));
    const { error } = await supabase.from("qualification_requirements").insert({
      organisation_id: ws.organisation.id,
      qualification_type_id: parsed.data.typeId,
      role_id: parsed.data.roleId || null,
      department_id: parsed.data.departmentId || null,
    });
    if (error) await throwDbError(error);
    return { message: t("setup.requirementAdded") };
  });
}

export async function removeQualificationRequirement(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("requirementId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("qualification_requirements")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    // RLS hides requirements outside the caller's departments: nothing removed means not allowed.
    if (!data?.length) throw new ActionError(t("errors.notYours"));
    return { message: t("setup.requirementRemoved") };
  });
}
