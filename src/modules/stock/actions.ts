"use server";

import { stockAccess } from "./data";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { can } from "@/core/tenancy";
import {
  ADJUST_REASONS,
  GIVEN_REASONS,
  MAX_DELIVERY_LINES,
  STOCK_CATEGORIES,
  STOCK_UNITS,
  WASTE_REASONS,
  parseQuantity,
} from "./constants";
import { unitCostOf } from "./cost";

const NS = "stock";

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "")
    ? null
    : v;
const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());
const optionalString = z.preprocess(emptyToNull, z.string().trim().max(40).nullable());

/** What was paid and for how many → the exact cost of one, in pence. Nothing typed → null. */
function unitCost(price: string | null, per: string | null, message: string): number | null {
  const cost = unitCostOf(price ?? "", per ?? "");
  if (cost === undefined) throw new ActionError(message);
  return cost;
}

function quantityOrNull(value: string | null, message: string): number | null {
  if (value === null) return null;
  const q = parseQuantity(value);
  if (q === null) throw new ActionError(message);
  return q;
}

function fields(fd: FormData, names: string[]) {
  return Object.fromEntries(names.map((n) => [n, fd.get(n)]));
}

// Suppliers -------------------------------------------------------------------------

export async function saveSupplier(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase, base }) => {
      const parsed = z
        .object({
          supplierId: optionalUuid,
          name: z.string().trim().min(2).max(120),
          contactName: optionalText(120),
          phone: optionalText(40),
          email: optionalText(200),
          accountRef: optionalText(60),
          orderDays: optionalText(200),
          notes: optionalText(1000),
        })
        .safeParse(
          fields(fd, [
            "supplierId",
            "name",
            "contactName",
            "phone",
            "email",
            "accountRef",
            "orderDays",
            "notes",
          ]),
        );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { data, error } = await supabase.rpc("st_save_supplier", {
        p_organisation_id: ws.organisation.id,
        p_supplier_id: d.supplierId,
        p_name: d.name,
        p_contact_name: d.contactName,
        p_phone: d.phone,
        p_email: d.email,
        p_account_ref: d.accountRef,
        p_order_days: d.orderDays,
        p_notes: d.notes,
      });
      if (error) await throwDbError(error);
      if (!d.supplierId) destination = `${base}/stock/suppliers/${data}?saved=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function setSupplierArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ supplierId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse(fields(fd, ["supplierId", "archived"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("st_set_supplier_archived", {
        p_organisation_id: ws.organisation.id,
        p_supplier_id: parsed.data.supplierId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await throwDbError(error);
    },
  );
}

// Items -----------------------------------------------------------------------------

export async function saveItem(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = z
        .object({
          itemId: optionalUuid,
          locationId: optionalUuid,
          name: z.string().trim().min(2).max(120),
          category: z.enum(STOCK_CATEGORIES),
          unit: z.enum(STOCK_UNITS),
          storageArea: optionalText(60),
          supplierId: optionalUuid,
          supplierCode: optionalText(60),
          cost: optionalString,
          costPer: optionalString,
          par: optionalString,
          reorder: optionalString,
          opening: optionalString,
        })
        .safeParse(
          fields(fd, [
            "itemId",
            "locationId",
            "name",
            "category",
            "unit",
            "storageArea",
            "supplierId",
            "supplierCode",
            "cost",
            "costPer",
            "par",
            "reorder",
            "opening",
          ]),
        );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      if (!d.itemId && !d.locationId) throw new ActionError(t("errors.property"));
      const cost = unitCost(d.cost, d.costPer, t("errors.cost")) ?? 0;
      const par = quantityOrNull(d.par, t("errors.quantity"));
      const reorder = quantityOrNull(d.reorder, t("errors.quantity"));
      const opening = d.itemId ? null : quantityOrNull(d.opening, t("errors.quantity"));
      if (par !== null && reorder !== null && reorder > par) {
        throw new ActionError(t("errors.reorderAbovePar"));
      }
      const { data, error } = await supabase.rpc("st_save_item", {
        p_organisation_id: ws.organisation.id,
        p_item_id: d.itemId,
        p_location_id: d.locationId,
        p_name: d.name,
        p_category: d.category,
        p_unit: d.unit,
        p_storage_area: d.storageArea,
        p_supplier_id: d.supplierId,
        p_supplier_code: d.supplierCode,
        p_unit_cost_pence: Math.round(cost),
        p_unit_cost_exact: cost,
        p_par_level: par,
        p_reorder_level: reorder,
        p_opening_quantity: opening,
      });
      if (error) await throwDbError(error);
      if (!d.itemId) destination = `${base}/stock/items/${data}?saved=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function setItemArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ itemId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse(fields(fd, ["itemId", "archived"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("st_set_item_archived", {
        p_organisation_id: ws.organisation.id,
        p_item_id: parsed.data.itemId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await throwDbError(error);
    },
  );
}

// Waste, deliveries, adjustments -----------------------------------------------------

function requireStockUser(ws: Parameters<typeof can>[0]) {
  return can(ws, "stock.count") || can(ws, "stock.manage");
}

export async function recordWaste(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "stock" }, async ({ ws, supabase, t }) => {
    if (!requireStockUser(ws)) return invalidInput();
    const parsed = z
      .object({
        itemId: z.uuid(),
        quantity: z.string().trim().min(1).max(20),
        reason: z.enum([...WASTE_REASONS, ...GIVEN_REASONS]),
        note: optionalText(500),
        clientId: z.uuid(),
      })
      .safeParse(fields(fd, ["itemId", "quantity", "reason", "note", "clientId"]));
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const quantity = parseQuantity(d.quantity);
    if (quantity === null || quantity <= 0) throw new ActionError(t("errors.quantity"));
    if (d.reason === "other" && (d.note?.length ?? 0) < 3) {
      throw new ActionError(t("errors.wasteNote"));
    }
    const { error } = await supabase.rpc("st_record_waste", {
      p_organisation_id: ws.organisation.id,
      p_item_id: d.itemId,
      p_quantity: quantity,
      p_reason: d.reason,
      p_note: d.note,
      p_client_id: d.clientId,
    });
    if (error) await throwDbError(error);
    return { message: t("waste.saved") };
  });
}

const deliverySchema = z.object({
  locationId: z.uuid(),
  supplierId: optionalUuid,
  reference: optionalText(60),
  clientId: z.uuid(),
  /** The order it belongs to, when there is one. */
  orderId: optionalUuid,
  lines: z
    .array(
      z.object({
        itemId: z.uuid(),
        quantity: z.string().trim().min(1).max(20),
        cost: optionalString,
        costPer: optionalString,
      }),
    )
    .min(1)
    .max(MAX_DELIVERY_LINES),
});

/** Books a delivery in. Only managers' costs are used (the database ignores the rest). */
export async function bookDelivery(input: { orgSlug: string } & z.input<typeof deliverySchema>) {
  return runAction(input, { namespace: NS, module: "stock" }, async ({ ws, supabase, t }) => {
    if (!requireStockUser(ws)) return invalidInput();
    const parsed = deliverySchema.safeParse(input);
    if (!parsed.success) throw new ActionError(t("errors.delivery"));
    const d = parsed.data;
    const { manager } = await stockAccess(ws, d.locationId);
    const lines = d.lines.map((l) => {
      const quantity = parseQuantity(l.quantity);
      if (quantity === null || quantity <= 0) throw new ActionError(t("errors.quantity"));
      const cost = manager ? unitCost(l.cost, l.costPer, t("errors.cost")) : null;
      return { item_id: l.itemId, quantity, ...(cost === null ? {} : { unit_cost_exact: cost }) };
    });
    if (new Set(lines.map((l) => l.item_id)).size !== lines.length) {
      throw new ActionError(t("errors.duplicateLine"));
    }
    const { error } = await supabase.rpc("st_book_delivery", {
      p_organisation_id: ws.organisation.id,
      p_location_id: d.locationId,
      p_supplier_id: d.supplierId,
      p_reference: d.reference,
      p_lines: lines,
      p_client_id: d.clientId,
      ...(d.orderId ? { p_order_id: d.orderId } : {}),
    });
    if (error) await throwDbError(error);
    return { message: t("deliveries.saved", { count: lines.length }) };
  });
}

export async function adjustStock(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          itemId: z.uuid(),
          direction: z.enum(["add", "remove"]),
          quantity: z.string().trim().min(1).max(20),
          reason: z.enum(ADJUST_REASONS),
          note: z.string().trim().min(3).max(500),
          clientId: z.uuid(),
        })
        .safeParse(fields(fd, ["itemId", "direction", "quantity", "reason", "note", "clientId"]));
      if (!parsed.success) throw new ActionError(t("errors.adjust"));
      const d = parsed.data;
      const quantity = parseQuantity(d.quantity);
      if (quantity === null || quantity <= 0) throw new ActionError(t("errors.quantity"));
      if (d.reason === "supplier_return" && d.direction === "add") {
        throw new ActionError(t("errors.returnAdds"));
      }
      const { error } = await supabase.rpc("st_adjust", {
        p_organisation_id: ws.organisation.id,
        p_item_id: d.itemId,
        p_change: d.direction === "add" ? quantity : -quantity,
        p_reason: d.reason,
        p_note: d.note,
        p_client_id: d.clientId,
      });
      if (error) await throwDbError(error);
    },
  );
}

// Stocktakes ----------------------------------------------------------------------

export async function startStocktake(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "stock" },
    async ({ ws, supabase, base }) => {
      if (!requireStockUser(ws)) return invalidInput();
      const parsed = z
        .object({
          locationId: z.uuid(),
          category: z.preprocess(emptyToNull, z.enum(STOCK_CATEGORIES).nullable()),
          clientId: optionalUuid,
        })
        .safeParse(fields(fd, ["locationId", "category", "clientId"]));
      if (!parsed.success) return invalidInput();
      const { data, error } = await supabase.rpc("st_start_stocktake", {
        p_organisation_id: ws.organisation.id,
        p_location_id: parsed.data.locationId,
        p_category: parsed.data.category,
        p_client_id: parsed.data.clientId,
      });
      if (error) await throwDbError(error);
      destination = `${base}/stock/stocktakes/${data}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

const countSchema = z.object({
  stocktakeId: z.uuid(),
  itemId: z.uuid(),
  quantity: z.number().min(0).max(1_000_000),
  clientId: z.uuid(),
  countedAt: z.iso.datetime({ offset: true }).nullable().optional(),
});

/** One count from the counting screen (retries with the same device id are ignored). */
export async function recordCount(input: { orgSlug: string } & z.input<typeof countSchema>) {
  return runAction(
    input,
    { namespace: NS, module: "stock", revalidate: false },
    async ({ ws, supabase }) => {
      if (!requireStockUser(ws)) return invalidInput();
      const parsed = countSchema.safeParse(input);
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("st_record_count", {
        p_organisation_id: ws.organisation.id,
        p_stocktake_id: d.stocktakeId,
        p_item_id: d.itemId,
        p_quantity: d.quantity,
        p_client_id: d.clientId,
        p_counted_at: d.countedAt ?? null,
      });
      if (error) await throwDbError(error);
    },
  );
}

export async function submitStocktake(input: {
  orgSlug: string;
  stocktakeId: string;
  note: string;
}) {
  let destination: string | null = null;
  const result = await runAction(
    input,
    { namespace: NS, module: "stock" },
    async ({ ws, supabase, base }) => {
      if (!requireStockUser(ws)) return invalidInput();
      const parsed = z.object({ stocktakeId: z.uuid(), note: optionalText(1000) }).safeParse(input);
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("st_submit_stocktake", {
        p_organisation_id: ws.organisation.id,
        p_stocktake_id: parsed.data.stocktakeId,
        p_note: parsed.data.note,
      });
      if (error) await throwDbError(error);
      destination = `${base}/stock/stocktakes/${parsed.data.stocktakeId}?submitted=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function cancelStocktake(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "stock" }, async ({ ws, supabase }) => {
    if (!requireStockUser(ws)) return invalidInput();
    const parsed = z.object({ stocktakeId: z.uuid() }).safeParse(fields(fd, ["stocktakeId"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("st_cancel_stocktake", {
      p_organisation_id: ws.organisation.id,
      p_stocktake_id: parsed.data.stocktakeId,
    });
    if (error) await throwDbError(error);
  });
}

export async function approveStocktake(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "stock", permissions: ["stock.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ stocktakeId: z.uuid(), note: optionalText(1000) })
        .safeParse(fields(fd, ["stocktakeId", "note"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("st_approve_stocktake", {
        p_organisation_id: ws.organisation.id,
        p_stocktake_id: parsed.data.stocktakeId,
        p_note: parsed.data.note,
      });
      if (error) await throwDbError(error);
    },
  );
}
