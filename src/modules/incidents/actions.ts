"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { can } from "@/core/tenancy";
import {
  FOOD_CATEGORIES,
  INCIDENT_KINDS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  isOwnPhotoPath,
} from "./constants";
import { recoverySchema } from "./guest/schema";

const NS = "incidents";

const emptyToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

const reportSchema = z.object({
  locationId: z.uuid(),
  departmentId: z.preprocess(emptyToNull, z.uuid().nullable()),
  kind: z.enum(INCIDENT_KINDS),
  severity: z.enum(INCIDENT_SEVERITIES),
  title: z.string().trim().min(3, "title").max(120, "title"),
  description: z.string().trim().max(2000).default(""),
  photoPath: z.preprocess(emptyToNull, z.string().max(300).nullable()),
  foodCategory: z.preprocess(emptyToNull, z.enum(FOOD_CATEGORIES).nullable()),
});

export async function reportIssue(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "incidents", permissions: ["incidents.report"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = reportSchema.safeParse({
        locationId: fd.get("locationId"),
        departmentId: fd.get("departmentId"),
        kind: fd.get("kind"),
        severity: fd.get("severity"),
        title: fd.get("title"),
        description: fd.get("description") ?? "",
        photoPath: fd.get("photoPath"),
        foodCategory: fd.get("foodCategory"),
      });
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        throw new ActionError(
          field === "title"
            ? t("errors.title")
            : field === "kind"
              ? t("errors.kind")
              : t("errors.generic"),
        );
      }
      const d = parsed.data;
      if (d.kind === "food_safety" && !d.foodCategory)
        throw new ActionError(t("errors.foodCategory"));
      if (d.photoPath && !isOwnPhotoPath(d.photoPath, ws.organisation.id, ws.user.id)) {
        return invalidInput();
      }
      const { data, error } = await supabase
        .from("incident_reports")
        .insert({
          organisation_id: ws.organisation.id,
          location_id: d.locationId,
          department_id: d.departmentId,
          kind: d.kind,
          severity: d.severity,
          title: d.title,
          description: d.description || null,
          photo_path: d.photoPath,
          food_category: d.kind === "food_safety" ? d.foodCategory : null,
        })
        .select("id")
        .single();
      if (error) await throwDbError(error);
      destination = `${base}/issues/${data!.id}?reported=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

const updateSchema = z.object({
  issueId: z.uuid(),
  status: z.enum(INCIDENT_STATUSES),
  severity: z.preprocess(emptyToNull, z.enum(INCIDENT_SEVERITIES).nullable()),
  assignedTo: z.preprocess(emptyToNull, z.uuid().nullable()),
  resolutionNotes: z.string().trim().max(2000).default(""),
});

/** Managers change status, priority and owner; the owner can change status and notes. */
export async function updateIssue(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "incidents" }, async ({ ws, supabase, t }) => {
    const parsed = updateSchema.safeParse({
      issueId: fd.get("issueId"),
      status: fd.get("status"),
      severity: fd.get("severity"),
      assignedTo: fd.get("assignedTo"),
      resolutionNotes: fd.get("resolutionNotes") ?? "",
    });
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const patch: {
      status: string;
      resolution_notes: string | null;
      severity?: string;
      assigned_to?: string | null;
    } = { status: d.status, resolution_notes: d.resolutionNotes || null };
    if (can(ws, "incidents.manage")) {
      if (d.severity) patch.severity = d.severity;
      patch.assigned_to = d.assignedTo;
    }
    const { data, error } = await supabase
      .from("incident_reports")
      .update(patch)
      .eq("id", d.issueId)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error?.code === "23514" && error.message === "guest_recovery_required") {
      throw new ActionError(t("guest.needsRecovery"));
    }
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: d.status === "resolved" ? t("resolvedNotice") : t("updated") };
  });
}

/** "I'll take it": a manager becomes the owner and starts work on an unowned issue. */
export async function takeIssue(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "incidents", permissions: ["incidents.manage"] },
    async ({ ws, supabase, t }) => {
      const id = z.uuid().safeParse(fd.get("issueId"));
      if (!id.success) return invalidInput();
      const { data, error } = await supabase
        .from("incident_reports")
        .update({ assigned_to: ws.user.id, status: "in_progress" })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .is("assigned_to", null)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      return { message: t("taken") };
    },
  );
}

/** "Putting it right": how a guest complaint or request was put right, and what it cost (managers). */
export async function saveGuestRecovery(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "incidents", permissions: ["incidents.manage"] },
    async ({ supabase, t }) => {
      const parsed = recoverySchema.safeParse({
        issueId: fd.get("issueId"),
        area: fd.get("area"),
        cause: fd.get("cause"),
        recovery: fd.getAll("recovery"),
        cost: fd.get("cost") ?? "",
        outcome: fd.get("outcome"),
      });
      if (!parsed.success) {
        if (parsed.error.issues.some((i) => i.path[0] === "cost")) {
          throw new ActionError(t("guest.costInvalid"));
        }
        return invalidInput();
      }
      const d = parsed.data;
      const { error } = await supabase.rpc("guest_recovery_save", {
        p_incident: d.issueId,
        p_area: d.area,
        p_cause: d.cause,
        p_recovery: d.recovery,
        p_cost_pence: d.cost,
        p_outcome: d.outcome,
      });
      if (error?.code === "22023") throw new ActionError(t("guest.notGuest"));
      if (error) await throwDbError(error);
      return { message: t("guest.saved") };
    },
  );
}
