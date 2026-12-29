"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import { can, requirePermission } from "@/core/tenancy";
import {
  FOOD_CATEGORIES,
  INCIDENT_KINDS,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  isOwnPhotoPath,
} from "./constants";
import { recoveryKey, recoverySchema } from "./guest/schema";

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

/** What the page showed, so that a save changes only what the person changed. */
const shownSchema = z.object({
  status: z.string(),
  severity: z.string(),
  assignedTo: z.string(),
  resolutionNotes: z.string(),
});
/** A form sends line ends as CRLF, whatever was stored. */
const lines = (text: string) => text.replace(/\r\n/g, "\n").trim();
function shownIssue(value: FormDataEntryValue | null) {
  if (typeof value !== "string") return null;
  try {
    return shownSchema.safeParse(JSON.parse(value)).data ?? null;
  } catch {
    return null;
  }
}

/** "Putting it right" from the form: null when nobody changed it, else checked and ready to save. */
function changedRecovery(fd: FormData, t: Translate) {
  if (!fd.has("recoveryWas")) return null;
  const text = (name: string) => String(fd.get(name) ?? "");
  const typed = {
    area: text("area"),
    cause: text("cause"),
    recovery: fd.getAll("recovery").map(String),
    cost: text("cost"),
    outcome: text("outcome"),
  };
  if (recoveryKey(typed) === fd.get("recoveryWas")) return null;
  const parsed = recoverySchema.safeParse({ issueId: fd.get("issueId"), ...typed });
  if (parsed.success) return parsed.data;
  throw new ActionError(
    parsed.error.issues.some((i) => i.path[0] === "cost")
      ? t("guest.costInvalid")
      : t("guest.unfinished"),
  );
}

/**
 * Managers change status, priority and owner; the owner can change status and notes. On a guest
 * complaint, a manager's one save also records how it was put right, first: resolving needs it.
 */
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
    const manager = can(ws, "incidents.manage");
    if (fd.has("recoveryWas")) requirePermission(ws, "incidents.manage");
    const recovery = changedRecovery(fd, t);

    const was = shownIssue(fd.get("issueWas"));
    const patch: {
      status?: string;
      resolution_notes?: string | null;
      severity?: string;
      assigned_to?: string | null;
    } = {};
    if (d.status !== was?.status) patch.status = d.status;
    if (!was || lines(d.resolutionNotes) !== lines(was.resolutionNotes))
      patch.resolution_notes = d.resolutionNotes || null;
    if (manager) {
      if (d.severity && d.severity !== was?.severity) patch.severity = d.severity;
      if (!was || (d.assignedTo ?? "") !== was.assignedTo) patch.assigned_to = d.assignedTo;
    }

    if (recovery) {
      const { error } = await supabase.rpc("guest_recovery_save", {
        p_incident: recovery.issueId,
        p_area: recovery.area,
        p_cause: recovery.cause,
        p_recovery: recovery.recovery,
        p_cost_pence: recovery.cost,
        p_outcome: recovery.outcome,
      });
      if (error?.code === "22023") throw new ActionError(t("guest.notGuest"));
      if (error) await throwDbError(error);
    }
    if (Object.keys(patch).length > 0) {
      const { data, error } = await supabase
        .from("incident_reports")
        .update(patch)
        .eq("id", d.issueId)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error?.code === "23514" && error.message === "guest_recovery_required") {
        throw new ActionError(t(manager ? "guest.needsRecovery" : "guest.needsManager"));
      }
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
    } else if (recovery) {
      return { message: t("guest.saved") };
    }
    return { message: patch.status === "resolved" ? t("resolvedNotice") : t("updated") };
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
