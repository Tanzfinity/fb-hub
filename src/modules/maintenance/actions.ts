"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { poundsToPence } from "@/core/money";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { can } from "@/core/tenancy";
import {
  ASSET_CATEGORIES,
  JOB_KINDS,
  JOB_PRIORITIES,
  JOB_STATUSES,
  isOwnPhotoPath,
} from "./constants";
import { loaded } from "@/lib/supabase/loaded";

const NS = "maintenance";

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || (typeof v === "string" && v.trim() === "") ? null : v;
const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
const optionalDate = z.preprocess(emptyToNull, z.iso.date().nullable());
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());

const reportSchema = z
  .object({
    locationId: z.uuid(),
    assetId: optionalUuid,
    kind: z.enum(JOB_KINDS),
    title: z.string().trim().min(3, "title").max(120, "title"),
    details: optionalText(2000),
    priority: z.enum(JOB_PRIORITIES),
    dueOn: optionalDate,
    photoPath: optionalText(300),
    sourceType: z.enum(["manual", "handover", "incident"]),
    sourceId: optionalUuid,
    clientId: optionalUuid,
  })
  .refine((d) => (d.sourceType === "manual") === (d.sourceId === null));

/** Report a fault (anyone with maintenance.report) or plan a service (managers). */
export async function reportJob(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "maintenance", permissions: ["maintenance.report"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = reportSchema.safeParse({
        locationId: fd.get("locationId"),
        assetId: fd.get("assetId"),
        kind: fd.get("kind") ?? "fault",
        title: fd.get("title"),
        details: fd.get("details"),
        priority: fd.get("priority") ?? "normal",
        dueOn: fd.get("dueOn"),
        photoPath: fd.get("photoPath"),
        sourceType: fd.get("sourceType") || "manual",
        sourceId: fd.get("sourceId"),
        clientId: fd.get("clientId"),
      });
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        throw new ActionError(field === "title" ? t("errors.title") : t("errors.generic"));
      }
      const d = parsed.data;
      if (d.kind === "service" && !can(ws, "maintenance.manage")) return invalidInput();
      if (d.photoPath && !isOwnPhotoPath(d.photoPath, ws.organisation.id, ws.user.id)) {
        return invalidInput();
      }
      const { data, error } = await supabase
        .from("mt_jobs")
        .insert({
          organisation_id: ws.organisation.id,
          location_id: d.locationId,
          asset_id: d.assetId,
          kind: d.kind,
          title: d.title,
          details: d.details,
          priority: d.priority,
          due_on: d.dueOn,
          photo_path: d.photoPath,
          source_type: d.sourceType,
          source_id: d.sourceId,
          client_id: d.clientId,
        })
        .select("id")
        .single();
      if (error?.code === "23505" && d.clientId) {
        // Sent twice (a retry after a lost response): show the job already saved.
        const { data: existing } = await loaded(
          supabase
            .from("mt_jobs")
            .select("id")
            .eq("organisation_id", ws.organisation.id)
            .eq("client_id", d.clientId)
            .maybeSingle(),
        );
        if (existing) {
          destination = `${base}/maintenance/${existing.id}`;
          return;
        }
      }
      if (error) await throwDbError(error);
      destination = `${base}/maintenance/${data!.id}?reported=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

const manageSchema = z.object({
  jobId: z.uuid(),
  priority: z.enum(JOB_PRIORITIES),
  assignedTo: optionalUuid,
  contractor: optionalText(120),
  dueOn: optionalDate,
});

/** Managers set priority, the person assigned, the contractor and the due date. */
export async function manageJob(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "maintenance", permissions: ["maintenance.manage"] },
    async ({ supabase, t }) => {
      const parsed = manageSchema.safeParse({
        jobId: fd.get("jobId"),
        priority: fd.get("priority"),
        assignedTo: fd.get("assignedTo"),
        contractor: fd.get("contractor"),
        dueOn: fd.get("dueOn"),
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("mt_manage_job", {
        p_job: d.jobId,
        p_priority: d.priority,
        p_assigned_to: d.assignedTo,
        p_contractor: d.contractor,
        p_due_on: d.dueOn,
      });
      if (error) await throwDbError(error);
      return { message: t("saved") };
    },
  );
}

const statusSchema = z.object({
  jobId: z.uuid(),
  status: z.enum(JOB_STATUSES),
  text: optionalText(2000),
  cost: optionalText(20),
});

/** Managers, or the person assigned, move a job on. The database checks who may do what. */
export async function setJobStatus(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "maintenance" }, async ({ supabase, t }) => {
    const parsed = statusSchema.safeParse({
      jobId: fd.get("jobId"),
      status: fd.get("status"),
      text: fd.get("text"),
      cost: fd.get("cost"),
    });
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    let costPence: number | null = null;
    if (d.cost && d.status === "fixed") {
      costPence = /^[£\s]*0+(\.0{1,2})?$/.test(d.cost) ? 0 : poundsToPence(d.cost);
      if (costPence === null) throw new ActionError(t("errors.cost"));
    }
    const { error } = await supabase.rpc("mt_set_job_status", {
      p_job: d.jobId,
      p_status: d.status,
      p_text: d.text,
      p_cost_pence: costPence,
    });
    if (error) await throwDbError(error);
    return { message: d.status === "fixed" ? t("fixedNotice") : t("statusSaved") };
  });
}

const noteSchema = z.object({ jobId: z.uuid(), body: z.string().trim().min(1).max(2000) });

/** Anyone who can see a job adds to its history. Notes are never changed. */
export async function addJobNote(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "maintenance", permissions: ["maintenance.report"] },
    async ({ ws, supabase, t }) => {
      const parsed = noteSchema.safeParse({ jobId: fd.get("jobId"), body: fd.get("body") });
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.from("mt_job_notes").insert({
        organisation_id: ws.organisation.id,
        job_id: parsed.data.jobId,
        body: parsed.data.body,
      });
      if (error) await throwDbError(error);
      return { message: t("noteSaved") };
    },
  );
}

const assetSchema = z.object({
  assetId: optionalUuid,
  locationId: z.uuid(),
  name: z.string().trim().min(2).max(80),
  category: z.enum(ASSET_CATEGORIES),
  make: optionalText(80),
  model: optionalText(80),
  serialNumber: optionalText(80),
  locationDetail: optionalText(80),
  purchasedOn: optionalDate,
  warrantyUntil: optionalDate,
  serviceIntervalMonths: z.preprocess(
    emptyToNull,
    z.coerce.number().int().min(1).max(60).nullable(),
  ),
  lastServicedOn: optionalDate,
  contractorName: optionalText(120),
  contractorPhone: optionalText(40),
  contractorEmail: z.preprocess(emptyToNull, z.email().max(160).nullable()),
  notes: optionalText(2000),
});

/** Add or change a piece of equipment (managers at that property). */
export async function saveAsset(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "maintenance", permissions: ["maintenance.manage"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = assetSchema.safeParse({
        assetId: fd.get("assetId"),
        locationId: fd.get("locationId"),
        name: fd.get("name"),
        category: fd.get("category"),
        make: fd.get("make"),
        model: fd.get("model"),
        serialNumber: fd.get("serialNumber"),
        locationDetail: fd.get("locationDetail"),
        purchasedOn: fd.get("purchasedOn"),
        warrantyUntil: fd.get("warrantyUntil"),
        serviceIntervalMonths: fd.get("serviceIntervalMonths"),
        lastServicedOn: fd.get("lastServicedOn"),
        contractorName: fd.get("contractorName"),
        contractorPhone: fd.get("contractorPhone"),
        contractorEmail: fd.get("contractorEmail"),
        notes: fd.get("notes"),
      });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const fields = {
        name: d.name,
        category: d.category,
        make: d.make,
        model: d.model,
        serial_number: d.serialNumber,
        location_detail: d.locationDetail,
        purchased_on: d.purchasedOn,
        warranty_until: d.warrantyUntil,
        service_interval_months: d.serviceIntervalMonths,
        last_serviced_on: d.lastServicedOn,
        contractor_name: d.contractorName,
        contractor_phone: d.contractorPhone,
        contractor_email: d.contractorEmail,
        notes: d.notes,
      };
      if (d.assetId) {
        const { data, error } = await supabase
          .from("mt_assets")
          .update(fields)
          .eq("id", d.assetId)
          .eq("organisation_id", ws.organisation.id)
          .select("id");
        if (error) await throwDbError(error);
        if (!data?.length) return invalidInput();
        return { message: t("saved") };
      }
      const { data, error } = await supabase
        .from("mt_assets")
        .insert({ ...fields, organisation_id: ws.organisation.id, location_id: d.locationId })
        .select("id")
        .single();
      if (error) await throwDbError(error);
      destination = `${base}/maintenance/equipment/${data!.id}?created=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

/** Archive or restore equipment (it keeps its history). */
export async function setAssetArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "maintenance", permissions: ["maintenance.manage"] },
    async ({ ws, supabase, t }) => {
      const id = z.uuid().safeParse(fd.get("assetId"));
      if (!id.success) return invalidInput();
      const archive = fd.get("archive") === "1";
      const { data, error } = await supabase
        .from("mt_assets")
        .update({ archived_at: archive ? new Date().toISOString() : null })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      return { message: archive ? t("register.archivedNotice") : t("register.restoredNotice") };
    },
  );
}

/** Copy food-safety fridges, freezers and hot-holding units into the register. */
export async function importFoodSafetyEquipment(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "maintenance", permissions: ["maintenance.manage"] },
    async ({ ws, supabase, t }) => {
      const { data, error } = await supabase.rpc("mt_import_fs_equipment", {
        p_organisation_id: ws.organisation.id,
      });
      if (error) await throwDbError(error);
      return { message: t("register.importDone", { count: data ?? 0 }) };
    },
  );
}
