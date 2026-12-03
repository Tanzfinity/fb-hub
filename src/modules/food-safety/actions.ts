"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";
import { CLEANING_FREQUENCIES, DELIVERY_OUTCOMES, EQUIPMENT_KINDS } from "./constants";
import { parseTemperature } from "./format";

const NS = "foodSafety";
const RECORD = {
  namespace: NS,
  module: "food_safety" as const,
  permissions: ["food_safety.record" as const],
};
const MANAGE = {
  namespace: NS,
  module: "food_safety" as const,
  permissions: ["food_safety.manage" as const],
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);
const get = (fd: FormData, key: string) => fd.get(key) ?? "";
const optionalTemp = (fd: FormData, key: string) => {
  const raw = String(get(fd, key)).trim();
  if (!raw) return { ok: true as const, value: null };
  const value = parseTemperature(raw);
  return value === null ? { ok: false as const } : { ok: true as const, value };
};
/** Idempotency key from the form, so a double tap or retry records once. */
const clientId = (fd: FormData) => {
  const parsed = uuidSchema.safeParse(fd.get("clientId"));
  return parsed.success ? parsed.data : null;
};
const isDuplicate = (error: { code?: string; message?: string }) =>
  error.code === "23505" && /client_id/.test(error.message ?? "");

// Temperatures ------------------------------------------------------------------

export async function logTemperature(_: ActionResult, fd: FormData) {
  return runAction(fd, RECORD, async ({ ws, supabase, t }) => {
    const equipmentId = uuidSchema.safeParse(fd.get("equipmentId"));
    if (!equipmentId.success) return invalidInput();
    const reading = parseTemperature(get(fd, "reading"));
    if (reading === null) throw new ActionError(t("errors.reading"));
    const text = z
      .object({ actionTaken: optionalText(500), note: optionalText(500) })
      .safeParse({ actionTaken: get(fd, "actionTaken"), note: get(fd, "note") });
    if (!text.success) return invalidInput();
    const { data, error } = await supabase
      .from("fs_temperature_logs")
      .insert({
        organisation_id: ws.organisation.id,
        equipment_id: equipmentId.data,
        reading_c: reading,
        action_taken: text.data.actionTaken,
        note: text.data.note,
        client_id: clientId(fd),
      })
      .select("in_range")
      .single();
    if (error) {
      if (isDuplicate(error)) return { message: t("temperatures.logged") };
      await throwDbError(error);
    }
    return { message: data?.in_range ? t("temperatures.logged") : t("temperatures.loggedOut") };
  });
}

// Deliveries --------------------------------------------------------------------

const deliverySchema = z.object({
  locationId: z.uuid(),
  supplierName: z.string().trim().min(2).max(120),
  items: optionalText(500),
  invoiceRef: optionalText(60),
  outcome: z.enum(DELIVERY_OUTCOMES),
  issue: optionalText(500),
});

export async function recordDelivery(_: ActionResult, fd: FormData) {
  return runAction(fd, RECORD, async ({ ws, supabase, t }) => {
    const parsed = deliverySchema.safeParse({
      locationId: get(fd, "locationId"),
      supplierName: get(fd, "supplierName"),
      items: get(fd, "items"),
      invoiceRef: get(fd, "invoiceRef"),
      outcome: get(fd, "outcome"),
      issue: get(fd, "issue"),
    });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      throw new ActionError(field === "supplierName" ? t("errors.supplier") : t("errors.generic"));
    }
    const d = parsed.data;
    if (d.outcome !== "accepted" && (!d.issue || d.issue.length < 3)) {
      throw new ActionError(t("errors.issue"));
    }
    const chilled = optionalTemp(fd, "chilledTemp");
    const frozen = optionalTemp(fd, "frozenTemp");
    if (!chilled.ok || !frozen.ok) throw new ActionError(t("errors.reading"));
    const { error } = await supabase.from("fs_deliveries").insert({
      organisation_id: ws.organisation.id,
      location_id: d.locationId,
      supplier_name: d.supplierName,
      items: d.items,
      invoice_ref: d.invoiceRef,
      chilled_temp_c: chilled.value,
      frozen_temp_c: frozen.value,
      packaging_ok: fd.get("packagingOk") === "yes",
      dates_ok: fd.get("datesOk") === "yes",
      outcome: d.outcome,
      issue: d.outcome === "accepted" ? null : d.issue,
      client_id: clientId(fd),
    });
    if (error) {
      if (isDuplicate(error)) return { message: t("deliveries.recorded") };
      await throwDbError(error);
    }
    return {
      message: d.outcome === "accepted" ? t("deliveries.recorded") : t("deliveries.recordedIssue"),
    };
  });
}

// Cleaning ----------------------------------------------------------------------

export async function signOffCleaning(_: ActionResult, fd: FormData) {
  return runAction(fd, RECORD, async ({ ws, supabase, t }) => {
    const taskId = uuidSchema.safeParse(fd.get("taskId"));
    const period = z.iso.date().safeParse(fd.get("periodStart"));
    const note = optionalText(500).safeParse(get(fd, "note"));
    if (!taskId.success || !period.success || !note.success) return invalidInput();
    const { error } = await supabase.from("fs_cleaning_signoffs").insert({
      organisation_id: ws.organisation.id,
      task_id: taskId.data,
      period_start: period.data,
      note: note.data,
      client_id: clientId(fd),
    });
    if (error) {
      if (error.code === "23505") return { message: t("cleaning.signedOff") };
      await throwDbError(error);
    }
    return { message: t("cleaning.signedOff") };
  });
}

const taskSchema = z.object({
  locationId: z.uuid(),
  title: z.string().trim().min(2).max(120),
  area: optionalText(80),
  frequency: z.enum(CLEANING_FREQUENCIES),
  method: optionalText(1000),
  chemicals: optionalText(300),
  sopId: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
});

export async function addCleaningTask(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = taskSchema.safeParse({
      locationId: get(fd, "locationId"),
      title: get(fd, "title"),
      area: get(fd, "area"),
      frequency: get(fd, "frequency"),
      method: get(fd, "method"),
      chemicals: get(fd, "chemicals"),
      sopId: get(fd, "sopId"),
    });
    if (!parsed.success) throw new ActionError(t("errors.taskTitle"));
    const d = parsed.data;
    const { error } = await supabase.from("fs_cleaning_tasks").insert({
      organisation_id: ws.organisation.id,
      location_id: d.locationId,
      title: d.title,
      area: d.area,
      frequency: d.frequency,
      method: d.method,
      chemicals: d.chemicals,
      sop_document_id: d.sopId,
    });
    if (error) await throwDbError(error);
    return { message: t("cleaning.added") };
  });
}

export async function archiveCleaningTask(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("taskId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("fs_cleaning_tasks")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("cleaning.archived") };
  });
}

// Equipment ---------------------------------------------------------------------

function readLimits(fd: FormData, t: (k: string) => string) {
  const min = optionalTemp(fd, "minC");
  const max = optionalTemp(fd, "maxC");
  if (!min.ok || !max.ok) throw new ActionError(t("errors.reading"));
  if (min.value === null && max.value === null) throw new ActionError(t("errors.limits"));
  if (min.value !== null && max.value !== null && min.value >= max.value) {
    throw new ActionError(t("errors.limitsOrder"));
  }
  return { min_c: min.value, max_c: max.value };
}

const equipmentSchema = z.object({
  name: z.string().trim().min(2).max(80),
  kind: z.enum(EQUIPMENT_KINDS),
});

export async function addEquipment(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const locationId = uuidSchema.safeParse(fd.get("locationId"));
    const parsed = equipmentSchema.safeParse({ name: get(fd, "name"), kind: get(fd, "kind") });
    if (!locationId.success) return invalidInput();
    if (!parsed.success) throw new ActionError(t("errors.equipmentName"));
    const limits = readLimits(fd, t);
    const { error } = await supabase.from("fs_equipment").insert({
      organisation_id: ws.organisation.id,
      location_id: locationId.data,
      ...parsed.data,
      ...limits,
    });
    if (error) await throwDbError(error);
    return { message: t("equipment.added") };
  });
}

export async function updateEquipment(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("equipmentId"));
    const parsed = equipmentSchema.safeParse({ name: get(fd, "name"), kind: get(fd, "kind") });
    if (!id.success) return invalidInput();
    if (!parsed.success) throw new ActionError(t("errors.equipmentName"));
    const limits = readLimits(fd, t);
    const { error } = await supabase
      .from("fs_equipment")
      .update({ ...parsed.data, ...limits })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("equipment.updated") };
  });
}

export async function archiveEquipment(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("equipmentId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("fs_equipment")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("equipment.archived") };
  });
}
