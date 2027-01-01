"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ForbiddenError, type PermissionKey } from "@/core/permissions";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";
import { can, type Workspace } from "@/core/tenancy";
import {
  DB_CODES,
  REFUSAL_TEXT_MONTHS,
  buildListInput,
  eightySixInput,
  prepItemInput,
  prepTaskInput,
  refusalInput,
  refusalNoteInput,
  taskStatusInput,
} from "./rules";

const NS = "fnb";
const MODULE = "daily_operations" as const;

function fields(fd: FormData, names: string[]) {
  return Object.fromEntries(
    names.map((n) => [n, fd.get(n) ?? undefined]).filter(([, v]) => v !== undefined),
  );
}

async function dbError(error: PostgrestError, t: Translate): Promise<never> {
  const key = error.code === "P0001" ? DB_CODES[error.message] : undefined;
  if (key) throw new ActionError(t(key));
  return throwDbError(error);
}

function requireAny(ws: Workspace, keys: PermissionKey[]) {
  if (!keys.some((k) => can(ws, k))) throw new ForbiddenError(keys[0]);
}

// Prep list ---------------------------------------------------------------------------------------

export async function savePrepItem(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.prep_manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = prepItemInput.safeParse(
        fields(fd, [
          "itemId",
          "locationId",
          "name",
          "section",
          "unit",
          "par",
          "departmentId",
          "recipeId",
          "stockItemId",
          "sort",
        ]),
      );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("fnb_prep_item_save", {
        p_org: ws.organisation.id,
        p_id: d.itemId,
        p_location: d.locationId,
        p_name: d.name,
        p_section: d.section,
        p_unit: d.unit,
        p_par: d.par,
        p_department: d.departmentId,
        p_recipe: d.recipeId,
        p_stock_item: d.stockItemId,
        p_sort: d.sort,
      });
      if (error) await dbError(error, t);
      return { message: t("prep.itemSaved") };
    },
  );
}

export async function archivePrepItem(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.prep_manage"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("itemId"));
      if (!id.success) return invalidInput();
      const archive = fd.get("archive") !== "0";
      const { error } = await supabase.rpc("fnb_prep_item_archive", {
        p_org: ws.organisation.id,
        p_id: id.data,
        p_archive: archive,
      });
      if (error) await dbError(error, t);
      return { message: t(archive ? "prep.itemArchived" : "prep.itemRestored") };
    },
  );
}

export async function buildPrepList(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.prep_manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = buildListInput.safeParse(fields(fd, ["locationId", "date", "period"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("fnb_build_prep_list", {
        p_org: ws.organisation.id,
        p_location: parsed.data.locationId,
        p_date: parsed.data.date,
        p_period: parsed.data.period,
      });
      if (error) await dbError(error, t);
      return { message: t("prep.listBuilt") };
    },
  );
}

export async function savePrepTask(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.prep_manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = prepTaskInput.safeParse(
        fields(fd, ["taskId", "listId", "name", "quantity", "unit", "assignedTo", "departmentId"]),
      );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("fnb_prep_task_save", {
        p_org: ws.organisation.id,
        p_id: d.taskId,
        p_list: d.listId,
        p_name: d.name,
        p_quantity: d.quantity,
        p_unit: d.unit,
        p_assigned_to: d.assignedTo,
        p_department: d.departmentId,
      });
      if (error) await dbError(error, t);
      return { message: t("prep.taskSaved") };
    },
  );
}

export async function setPrepTaskStatus(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws, ["fnb.prep", "fnb.prep_manage"]);
    const parsed = taskStatusInput.safeParse(fields(fd, ["taskId", "status", "note"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("fnb_prep_task_set_status", {
      p_org: ws.organisation.id,
      p_id: parsed.data.taskId,
      p_status: parsed.data.status,
      p_note: parsed.data.note,
    });
    if (error) await dbError(error, t);
  });
}

export async function closePrepList(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.prep_manage"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("listId"));
      if (!id.success) return invalidInput();
      const { error } = await supabase.rpc("fnb_prep_list_close", {
        p_org: ws.organisation.id,
        p_id: id.data,
      });
      if (error) await dbError(error, t);
      return { message: t("prep.listClosed") };
    },
  );
}

// 86 board ----------------------------------------------------------------------------------------

export async function markEightySix(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.eighty_six"] },
    async ({ ws, supabase, t }) => {
      const parsed = eightySixInput.safeParse(
        fields(fd, ["locationId", "name", "area", "reason", "note", "recipeId", "stockItemId"]),
      );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("fnb_eighty_six_mark", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_name: d.name,
        p_area: d.area,
        p_reason: d.reason,
        p_note: d.note,
        p_recipe: d.recipeId,
        p_stock_item: d.stockItemId,
      });
      if (error) await dbError(error, t);
      return { message: t("eightySix.marked", { name: d.name }) };
    },
  );
}

export async function backEightySix(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.eighty_six"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("entryId"));
      if (!id.success) return invalidInput();
      const { error } = await supabase.rpc("fnb_eighty_six_back", {
        p_org: ws.organisation.id,
        p_id: id.data,
      });
      if (error) await dbError(error, t);
      return { message: t("eightySix.backDone") };
    },
  );
}

// Refusals log ------------------------------------------------------------------------------------

export async function recordRefusal(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws, ["fnb.refusals_record", "fnb.refusals_view"]);
    const parsed = refusalInput().safeParse(
      fields(fd, [
        "locationId",
        "occurredAt",
        "area",
        "product",
        "reason",
        "idType",
        "description",
        "witnessId",
      ]),
    );
    if (!parsed.success) {
      if (parsed.error.issues.some((i) => i.path[0] === "occurredAt")) {
        throw new ActionError(t("errors.time"));
      }
      if (parsed.error.issues.some((i) => i.path[0] === "description")) {
        throw new ActionError(t("errors.description"));
      }
      return invalidInput();
    }
    const d = parsed.data;
    const { error } = await supabase.rpc("fnb_record_refusal", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_occurred_at: d.occurredAt,
      p_area: d.area,
      p_product: d.product,
      p_reason: d.reason,
      p_id_type: d.idType,
      p_description: d.description,
      p_witness: d.witnessId,
    });
    if (error) await dbError(error, t);
    return { message: t("refusals.recorded") };
  });
}

export async function reviewRefusal(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["fnb.refusals_view"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("refusalId"));
      if (!id.success) return invalidInput();
      const { error } = await supabase.rpc("fnb_review_refusal", {
        p_org: ws.organisation.id,
        p_id: id.data,
      });
      if (error) await dbError(error, t);
      return { message: t("refusals.reviewedDone") };
    },
  );
}

/** How long the words about a guest stay; the refusals themselves always do. */
export async function setRefusalTextMonths(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["org.manage"] },
    async ({ ws, supabase, t }) => {
      const months = z.coerce.number().safeParse(fd.get("months"));
      if (!months.success || !REFUSAL_TEXT_MONTHS.some((m) => m === months.data))
        return invalidInput();
      const { data, error } = await supabase
        .from("organisations")
        .update({ refusal_text_months: months.data })
        .eq("id", ws.organisation.id)
        .select("id");
      if (error) await dbError(error, t);
      if (!data?.length) throw new ActionError(t("refusals.keep.refused"));
      return { message: t("refusals.keep.saved", { months: months.data }) };
    },
  );
}

export async function addRefusalNote(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws, ["fnb.refusals_view", "fnb.refusals_record"]);
    const parsed = refusalNoteInput.safeParse(fields(fd, ["refusalId", "body"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("fnb_add_refusal_note", {
      p_org: ws.organisation.id,
      p_id: parsed.data.refusalId,
      p_body: parsed.data.body,
    });
    if (error) await dbError(error, t);
    return { message: t("refusals.noteAdded") };
  });
}
