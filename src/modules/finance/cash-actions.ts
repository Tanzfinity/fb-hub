"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/core/action-result";
import type { Json } from "@/lib/supabase/database.types";
import { finance, read, refuse } from "./action-tools";
import {
  accountSchema,
  balancesSchema,
  cashSettingsSchema,
  endPlanSchema,
  expectSchema,
  planSchema,
  tickSchema,
} from "./cash-schemas";

/** Everything that the cash flow is set up with. The database also asks for the whole business and access to pay. */

/** A form on the cash flow page itself goes back to the forecast, where what was saved can be seen; on the set-up it stays. */
async function goBack(fd: FormData, result: ActionResult): Promise<ActionResult> {
  if (result.status !== "success" || fd.get("back") !== "1") return result;
  const company = String(fd.get("company") ?? "");
  redirect(
    `/app/${encodeURIComponent(String(fd.get("orgSlug")))}/finance/cash-flow${company ? `?company=${encodeURIComponent(company)}` : ""}`,
  );
}

export async function saveCashSettings(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const v = await read(fd, cashSettingsSchema, t);
    const { error } = await supabase.rpc("fin_save_cash_settings", {
      p_org: ws.organisation.id,
      p_company: v.company,
      p: v.p as Json,
    });
    if (error) return refuse(error, t);
  });
}

export async function saveBankAccount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const v = await read(fd, accountSchema, t);
    const { error } = await supabase.rpc("fin_save_bank_account", {
      p_org: ws.organisation.id,
      p_company: v.company,
      p_id: v.id,
      p_name: v.name,
      p_overdraft_pence: v.overdraft,
      p_closed: v.closed,
    });
    if (error) return refuse(error, t);
    return { message: t(v.closed ? "cash.saved.accountClosed" : "cash.saved.account") };
  });
}

export async function saveBalances(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const result = await finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const v = await read(fd, balancesSchema, t);
    const { error } = await supabase.rpc("fin_save_balances", {
      p_org: ws.organisation.id,
      p_company: v.company,
      p_day: v.day,
      p_items: v.items,
      p_has_day: v.hasDay,
    });
    if (error) return refuse(error, t);
    return { message: t("cash.saved.balance") };
  });
  return goBack(fd, result);
}

export async function saveCashPlan(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const result = await finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const v = await read(fd, planSchema, t);
    const { error } = await supabase.rpc("fin_save_cash_plan", {
      p_org: ws.organisation.id,
      p_company: v.company,
      p: v.p,
    });
    if (error) return refuse(error, t);
    return { message: t("cash.saved.plan") };
  });
  return goBack(fd, result);
}

export async function endCashPlan(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const result = await finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const v = await read(fd, endPlanSchema, t);
    const { error } = await supabase.rpc("fin_end_cash_plan", {
      p_org: ws.organisation.id,
      p_id: v.id,
    });
    if (error) return refuse(error, t);
    return { message: t("cash.saved.planGone") };
  });
  return goBack(fd, result);
}

/** "Has this left the bank?" */
export async function tickCash(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const v = await read(fd, tickSchema, t);
    const { error } = await supabase.rpc("fin_tick_cash", {
      p_org: ws.organisation.id,
      p_company: v.company,
      p_key: v.key,
      p_due: v.due,
      p_left: v.left,
    });
    if (error) return refuse(error, t);
    return { message: t(v.left ? "cash.saved.left" : "cash.saved.kept") };
  });
}

/** The day that late event money is expected after all; empty: nobody knows. */
export async function expectInvoice(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.cash", async ({ ws, supabase, t }) => {
    const v = await read(fd, expectSchema, t);
    const { error } = await supabase.rpc("fin_expect_invoice", {
      p_org: ws.organisation.id,
      p_invoice: v.invoice,
      p_day: v.on,
    });
    if (error) return refuse(error, t);
  });
}
