"use server";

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
import { can } from "@/core/tenancy";
import { uuidSchema } from "@/core/schemas";
import {
  CLEANING_FREQUENCIES,
  DELIVERY_OUTCOMES,
  EQUIPMENT_KINDS,
  RETENTION_CHOICES,
  deliveryTooWarm,
} from "./constants";
import { parseTemperature } from "./format";
import type { CleaningEntry, TemperatureEntry } from "./outbox";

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

/** Our own storage path rule (the database checks it again): org/user/uuid.ext */
const photoPathSchema = z
  .string()
  .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/)
  .nullish()
  .transform((v) => v ?? null);

const temperatureSchema = z.object({
  orgSlug: z.string().min(1).max(80),
  clientId: z.uuid(),
  equipmentId: z.uuid(),
  reading: z.string().max(20),
  actionTaken: optionalText(500),
  recordedAt: z.iso.datetime(),
  photoPath: photoPathSchema,
});

/**
 * Records a reading. Called directly by the form and again by the device outbox
 * when a reading made offline is sent: the client id makes the replay safe and
 * recordedAt keeps the time it was taken.
 */
export async function saveTemperature(input: TemperatureEntry): Promise<ActionResult> {
  const parsed = temperatureSchema.safeParse(input);
  return runAction({ orgSlug: input?.orgSlug ?? "" }, RECORD, async ({ ws, supabase, t }) => {
    if (!parsed.success) return invalidInput();
    const e = parsed.data;
    const reading = parseTemperature(e.reading);
    if (reading === null) throw new ActionError(t("errors.reading"));
    const { data, error } = await supabase
      .from("fs_temperature_logs")
      .insert({
        organisation_id: ws.organisation.id,
        equipment_id: e.equipmentId,
        reading_c: reading,
        action_taken: e.actionTaken,
        client_id: e.clientId,
        recorded_at: e.recordedAt,
        photo_path: e.photoPath,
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
  supplierId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  supplierName: z
    .union([z.literal(""), z.string().trim().min(2).max(120)])
    .transform((v) => v || null),
  unapprovedReason: optionalText(500),
  items: optionalText(500),
  invoiceRef: optionalText(60),
  outcome: z.enum(DELIVERY_OUTCOMES),
  issue: optionalText(500),
  photoPath: photoPathSchema,
});

/** The database refused or changed nothing: set-up here is the kitchen's, so say that, never "saved". */
async function setupError(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "42501") throw new ActionError(t("setup.refused"));
  return throwDbError(error);
}

/** Exact, case-insensitive name match (LIKE wildcards escaped). */
const exactName = (name: string) => name.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The supplier a typed name refers to: an existing supplier with that name, else (for people
 * who can manage suppliers) a new one, not assessed. Others record the name only, as before.
 */
async function resolveTypedSupplier(
  ctx: { ws: ActionContext["ws"]; supabase: ActionContext["supabase"] },
  name: string,
): Promise<string | null> {
  const { ws, supabase } = ctx;
  const { data: found, error } = await supabase
    .from("suppliers")
    .select("id")
    .eq("organisation_id", ws.organisation.id)
    .ilike("name", exactName(name))
    .order("archived_at", { nullsFirst: true })
    .limit(1)
    .maybeSingle();
  if (error) await throwDbError(error);
  if (found) return found.id;
  if (!can(ws, "food_safety.manage") && !can(ws, "stock.manage")) return null;
  const { data: created, error: createError } = await supabase.rpc("st_save_supplier", {
    p_organisation_id: ws.organisation.id,
    p_supplier_id: null,
    p_name: name,
    p_contact_name: null,
    p_phone: null,
    p_email: null,
    p_account_ref: null,
    p_order_days: null,
    p_notes: null,
  });
  // The supplier list is not theirs to change: the delivery still goes in, with the name only.
  if (createError?.code === "42501") return null;
  if (createError) await throwDbError(createError);
  return (created as string | null) ?? null;
}

/**
 * Records a goods-in check. The supplier is picked from the list or typed; a supplier that is
 * not approved (or has an expired document) needs a reason, which the database checks too
 * (warn, don't block).
 */
export async function recordDelivery(_: ActionResult, fd: FormData) {
  return runAction(fd, RECORD, async ({ ws, supabase, t }) => {
    const parsed = deliverySchema.safeParse({
      locationId: get(fd, "locationId"),
      supplierId: get(fd, "supplierId"),
      supplierName: get(fd, "supplierName"),
      unapprovedReason: get(fd, "unapprovedReason"),
      items: get(fd, "items"),
      invoiceRef: get(fd, "invoiceRef"),
      outcome: get(fd, "outcome"),
      issue: get(fd, "issue"),
      photoPath: get(fd, "photoPath") || null,
    });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      throw new ActionError(field === "supplierName" ? t("errors.supplier") : t("errors.generic"));
    }
    const d = parsed.data;
    if (!d.supplierId && !d.supplierName) throw new ActionError(t("errors.supplierPick"));
    if (d.outcome !== "accepted" && (!d.issue || d.issue.length < 3)) {
      throw new ActionError(t("errors.issue"));
    }
    const chilled = optionalTemp(fd, "chilledTemp");
    if (!chilled.ok) throw new ActionError(t("errors.reading"));
    const supplierId =
      d.supplierId ?? (await resolveTypedSupplier({ ws, supabase }, d.supplierName as string));
    const { error } = await supabase.from("fs_deliveries").insert({
      organisation_id: ws.organisation.id,
      location_id: d.locationId,
      // With a supplier picked, the database fills in its current name.
      supplier_name: d.supplierName ?? "—",
      supplier_id: supplierId,
      unapproved_reason: d.unapprovedReason,
      items: d.items,
      invoice_ref: d.invoiceRef,
      chilled_temp_c: chilled.value,
      packaging_ok: fd.get("packagingOk") === "yes",
      dates_ok: fd.get("datesOk") === "yes",
      outcome: d.outcome,
      issue: d.outcome === "accepted" ? null : d.issue,
      client_id: clientId(fd),
      photo_path: d.photoPath,
    });
    if (error) {
      if (isDuplicate(error)) return { message: t("deliveries.recorded") };
      if (error.code === "P0001" && error.message === "unapproved_reason_required") {
        throw new ActionError(t("errors.unapprovedReason"));
      }
      await throwDbError(error);
    }
    // Frozen temperatures belong to the kitchen's checks (owner, 26/12/2026). A page opened before
    // then may still send one: the delivery is recorded and the person is told the reading was not.
    const warning = [
      deliveryTooWarm(d.outcome, chilled.value) && t("deliveries.tooWarm"),
      get(fd, "frozenTemp") && t("deliveries.frozenNotSaved"),
    ]
      .filter(Boolean)
      .join(" ");
    return {
      message: d.outcome === "accepted" ? t("deliveries.recorded") : t("deliveries.recordedIssue"),
      ...(warning ? { warning } : {}),
    };
  });
}

// Cleaning ----------------------------------------------------------------------

const signoffSchema = z.object({
  orgSlug: z.string().min(1).max(80),
  clientId: z.uuid(),
  taskId: z.uuid(),
  periodStart: z.iso.date(),
  note: optionalText(500),
  signedAt: z.iso.datetime(),
  photoPath: photoPathSchema,
});

/** Signs off a cleaning task for one period; also replayed by the device outbox. */
export async function saveCleaningSignoff(input: CleaningEntry): Promise<ActionResult> {
  const parsed = signoffSchema.safeParse(input);
  return runAction({ orgSlug: input?.orgSlug ?? "" }, RECORD, async ({ ws, supabase, t }) => {
    if (!parsed.success) return invalidInput();
    const e = parsed.data;
    const { error } = await supabase.from("fs_cleaning_signoffs").insert({
      organisation_id: ws.organisation.id,
      task_id: e.taskId,
      period_start: e.periodStart,
      note: e.note,
      client_id: e.clientId,
      signed_at: e.signedAt,
      photo_path: e.photoPath,
    });
    // Already signed off for this period (by this replay or by someone else).
    if (error?.code === "23505") return { message: t("cleaning.signedOff") };
    if (error) await throwDbError(error);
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
    if (error) await setupError(error, t);
    return { message: t("cleaning.added") };
  });
}

export async function archiveCleaningTask(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("taskId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("fs_cleaning_tasks")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await setupError(error, t);
    if (!data?.length) throw new ActionError(t("setup.refused"));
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

/**
 * The department of the equipment: null for none, nothing at all when the form did not ask (a page
 * opened before the field existed, or one whose departments did not load), so it is never cleared
 * by accident. The database checks that it belongs to the property.
 */
async function readDepartment(fd: FormData): Promise<{ department_id?: string | null }> {
  const value = fd.get("departmentId");
  if (value === null) return {};
  if (value === "") return { department_id: null };
  const id = uuidSchema.safeParse(value);
  return id.success ? { department_id: id.data } : invalidInput();
}

export async function addEquipment(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const locationId = uuidSchema.safeParse(fd.get("locationId"));
    const parsed = equipmentSchema.safeParse({ name: get(fd, "name"), kind: get(fd, "kind") });
    if (!locationId.success) return invalidInput();
    if (!parsed.success) throw new ActionError(t("errors.equipmentName"));
    const limits = readLimits(fd, t);
    const department = await readDepartment(fd);
    const { error } = await supabase.from("fs_equipment").insert({
      organisation_id: ws.organisation.id,
      location_id: locationId.data,
      ...parsed.data,
      ...limits,
      ...department,
    });
    if (error) await setupError(error, t);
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
    const department = await readDepartment(fd);
    const { data, error } = await supabase
      .from("fs_equipment")
      .update({ ...parsed.data, ...limits, ...department })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await setupError(error, t);
    if (!data?.length) throw new ActionError(t("setup.refused"));
    return { message: t("equipment.updated") };
  });
}

export async function archiveEquipment(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("equipmentId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("fs_equipment")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await setupError(error, t);
    if (!data?.length) throw new ActionError(t("setup.refused"));
    return { message: t("equipment.archived") };
  });
}

// Retention (owners) ------------------------------------------------------------

const OWNER = {
  namespace: NS,
  module: "food_safety" as const,
  permissions: ["org.manage" as const],
};

export async function setFoodSafetyRetention(_: ActionResult, fd: FormData) {
  return runAction(fd, OWNER, async ({ ws, supabase, t }) => {
    const raw = String(get(fd, "months"));
    const parsed = z
      .union([z.literal(""), z.enum(RETENTION_CHOICES.map(String) as [string, ...string[]])])
      .safeParse(raw);
    if (!parsed.success) return invalidInput();
    const months = parsed.data ? Number(parsed.data) : null;
    const { error } = await supabase
      .from("organisations")
      .update({ food_safety_retention_months: months })
      .eq("id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: months ? t("retention.saved", { months }) : t("retention.savedKeepAll") };
  });
}

/**
 * Permanently deletes temperature, delivery and cleaning records older than the
 * retention period (the database checks the owner permission and writes an
 * audit entry), then removes their photos from storage.
 */
export async function purgeFoodSafetyRecords(_: ActionResult, fd: FormData) {
  return runAction(fd, OWNER, async ({ ws, supabase, t }) => {
    if (fd.get("confirm") !== "yes") throw new ActionError(t("retention.confirmNeeded"));
    const { data, error } = await supabase.rpc("fs_purge_expired", {
      p_org: ws.organisation.id,
      p_dry_run: false,
    });
    if (error) await throwDbError(error);
    const result = (data ?? {}) as {
      temperatures?: number;
      deliveries?: number;
      signoffs?: number;
      photos?: string[];
    };
    const photos = (result.photos ?? []).filter((p) => p.startsWith(`${ws.organisation.id}/`));
    if (photos.length) {
      // Best effort: a photo left behind is unreachable (no record refers to it).
      const { error: storageError } = await supabase.storage
        .from("food-safety-photos")
        .remove(photos);
      if (storageError) console.error("[food-safety] photo clean-up failed");
    }
    const total = (result.temperatures ?? 0) + (result.deliveries ?? 0) + (result.signoffs ?? 0);
    return { message: t("retention.deleted", { count: total }) };
  });
}
