"use server";

import { redirect } from "next/navigation";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import type { Translate } from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import { finance, read, refuse } from "./action-tools";
import {
  askMoreSchema,
  assetSchema,
  assetsFromSchema,
  capexCheckSchema,
  decideMoreSchema,
  endOrderSchema,
  goneSchema,
  keepSchema,
  linkBillSchema,
  moneySchema,
  moveSchema,
  orderSchema,
  purchaseSchema,
  reviewSchema,
} from "./purchase-schemas";

/** Big purchases and what the business owns. The database decides who may take each step, and refuses with its own words. */

/** Nobody else can approve: nothing has changed, and the form asks the person to confirm that they decide alone. */
async function refuseOrAsk(error: PostgrestError, t: Translate): Promise<ActionResult> {
  if (error.code === "22023" && error.details === "alone")
    return { status: "error", message: undefined, data: { alone: true } };
  return refuse(error, t);
}

/** A draft, from nothing or from what it was. Opens it afterwards. */
export async function savePurchase(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let saved = "";
  const result = await finance(fd, "finance.capex", async ({ ws, supabase, t, base }) => {
    const p = await read(fd, purchaseSchema, t);
    const { data, error } = await supabase.rpc("fin_save_purchase", {
      p_org: ws.organisation.id,
      p: p as unknown as Json,
    });
    if (error) return refuse(error, t);
    saved = `${base}/finance/capex/${data}`;
  });
  if (saved) redirect(saved);
  return result;
}

/** Sends, takes back, approves, refuses, puts to use, closes or cancels. */
export async function movePurchase(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const deciding = ["approved", "refused"].includes(String(fd.get("to")));
  return finance(
    fd,
    deciding ? "finance.approve_capex" : "finance.capex",
    async ({ ws, supabase, t }) => {
      const v = await read(fd, moveSchema, t);
      const { error } = await supabase.rpc("fin_move_purchase", {
        p_org: ws.organisation.id,
        p_id: v.id,
        p_to: v.to,
        p_reason: v.reason,
        p_seen: v.seen,
        p_confirm: v.confirm,
        p_on: v.on,
      });
      if (error) return refuseOrAsk(error, t);
      return { message: t(`capex.moved.${v.to}`) };
    },
  );
}

export async function askMore(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, askMoreSchema, t);
    const { error } = await supabase.rpc("fin_ask_more", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_pence: v.amount!,
      p_reason: v.reason,
      p_seen: v.seen,
    });
    if (error) return refuse(error, t);
    return { message: t("capex.moved.asked") };
  });
}

export async function decideMore(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.approve_capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, decideMoreSchema, t);
    const { error } = await supabase.rpc("fin_decide_more", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_yes: v.yes === "yes",
      p_reason: v.reason,
      p_seen: v.seen,
      p_confirm: v.confirm,
    });
    if (error) return refuseOrAsk(error, t);
    return { message: t(`capex.moved.${v.yes === "yes" ? "approved" : "refused"}`) };
  });
}

export async function saveOrder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, orderSchema, t);
    const { error } = await supabase.rpc("fin_save_order", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p: {
        supplier_name: v.supplier,
        net_pence: v.net,
        vat_pence: v.vat,
        ordered_on: v.orderedOn,
        pay_on: v.payOn,
        seen: v.seen,
      },
    });
    if (error) return refuse(error, t);
    return { message: t("capex.order.saved") };
  });
}

export async function endOrder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, endOrderSchema, t);
    const { error } = await supabase.rpc("fin_end_order", {
      p_org: ws.organisation.id,
      p_order: v.order,
      p_how: v.how,
    });
    if (error) return refuse(error, t);
    return { message: t("capex.order.ended") };
  });
}

export async function saveStillNeeded(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, moneySchema, t);
    const { error } = await supabase.rpc("fin_set_still_needed", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_pence: v.amount,
      p_seen: v.seen,
    });
    if (error) return refuse(error, t);
  });
}

/** Puts a bill on a purchase, or takes it off. */
export async function linkBill(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, linkBillSchema, t);
    const { error } = await supabase.rpc("fin_link_bill", {
      p_org: ws.organisation.id,
      p_bill: v.bill,
      p_purchase: v.purchase,
      p_order: v.order,
    });
    if (error) return refuse(error, t);
    return { message: t(v.purchase ? "capex.bill.linked" : "capex.bill.unlinked") };
  });
}

export async function saveReview(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, reviewSchema, t);
    const { error } = await supabase.rpc("fin_save_review", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_months: v.months,
      p_benefit_pence: v.benefit!,
      p_note: v.note,
    });
    if (error) return refuse(error, t);
  });
}

// What the business owns ---------------------------------------------------------------

export async function saveAsset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const p = await read(fd, assetSchema, t);
    const { error } = await supabase.rpc("fin_save_asset", {
      p_org: ws.organisation.id,
      p: p as unknown as Json,
    });
    if (error) return refuse(error, t);
    return { message: t("capex.items.saved") };
  });
}

/** Sold, scrapped or lost: it stays in the list of what has gone. A mistake is deleted, while no closed month counted it. */
export async function removeAsset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, goneSchema, t);
    const { error } = await supabase.rpc("fin_remove_asset", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_on: v.on,
      p_sold_pence: v.sold,
      p_reason: v.how,
      p_seen: v.seen,
    });
    if (error) return refuse(error, t);
    return { message: t(`capex.items.${v.how === "mistake" ? "deleted" : "gone"}`) };
  });
}

export async function keepAsset(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.capex", async ({ ws, supabase, t }) => {
    const v = await read(fd, keepSchema, t);
    const { error } = await supabase.rpc("fin_keep_asset", {
      p_org: ws.organisation.id,
      p_id: v.id,
    });
    if (error) return refuse(error, t);
    return { message: t("capex.items.kept") };
  });
}

export async function saveCapexCheck(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const v = await read(fd, capexCheckSchema, t);
    const { error } = await supabase.rpc("fin_save_capex_check", {
      p_org: ws.organisation.id,
      p_company: v.company,
      p_year: v.year,
      p_opening: v.opening!,
      p_closing: v.closing!,
      p_depreciation: v.depreciation!,
      p_gone: v.gone!,
    });
    if (error) return refuse(error, t);
  });
}

/** From which month Taventra works out depreciation from the list. */
export async function saveAssetsFrom(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const { assetsFrom } = await read(fd, assetsFromSchema, t);
    const { error } = await supabase.rpc("fin_save_settings", {
      p_org: ws.organisation.id,
      p: { assets_from: assetsFrom },
    });
    if (error) return refuse(error, t);
    return { message: t("setup.saved") };
  });
}
