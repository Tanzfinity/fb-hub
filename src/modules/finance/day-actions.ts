"use server";

import type { ActionResult } from "@/core/action-result";
import type { Json } from "@/lib/supabase/database.types";
import { finance, read, refuse } from "./action-tools";
import {
  bankingSchema,
  dayBackSchema,
  dayMoveSchema,
  daySchema,
  paidOutSchema,
  undoBankingSchema,
} from "./day-schemas";

export async function saveDay(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, daySchema, t);
    const { error } = await supabase.rpc("fin_save_day", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_day: v.day,
      p_payload: v.payload as Json,
      p_version: v.version,
    });
    if (error) return refuse(error, t);
    return { message: t("close.day.fill.saved") };
  });
}

export async function handInDay(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, dayMoveSchema, t);
    const { error } = await supabase.rpc("fin_hand_in_day", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_day: v.day,
      p_version: v.version,
    });
    if (error) return refuse(error, t);
    return { message: t("close.day.act.handed") };
  });
}

/** `seen` goes back as it came: a sale or a count that arrived since then is never signed unseen. */
export async function closeDay(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.close_day", async ({ ws, supabase, t }) => {
    const v = await read(fd, dayMoveSchema, t);
    const { error } = await supabase.rpc("fin_close_day", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_day: v.day,
      p_version: v.version,
      p_seen: v.seen ?? "",
    });
    if (error) return refuse(error, t);
    return { message: t("close.day.act.closed") };
  });
}

export async function sendBackDay(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.close_day", async ({ ws, supabase, t }) => {
    const v = await read(fd, dayBackSchema, t);
    const { error } = await supabase.rpc("fin_send_back_day", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_day: v.day,
      p_reason: v.reason,
      p_version: v.version,
    });
    if (error) return refuse(error, t);
    return { message: t("close.day.act.sentBack") };
  });
}

export async function reopenClosedDay(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const v = await read(fd, dayBackSchema, t);
    const { error } = await supabase.rpc("fin_reopen_day", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_day: v.day,
      p_reason: v.reason,
      p_version: v.version,
    });
    if (error) return refuse(error, t);
    return { message: t("close.day.act.reopened") };
  });
}

export async function saveBanking(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, bankingSchema, t);
    const { error } = await supabase.rpc("fin_save_banking", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_id: null,
      p_banked_on: v.on,
      p_pence: v.pence,
      p_reference: v.reference,
    });
    if (error) return refuse(error, t);
    return { message: t("close.month.bank.saved") };
  });
}

export async function undoBanking(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, undoBankingSchema, t);
    const { error } = await supabase.rpc("fin_save_banking", {
      p_org: ws.organisation.id,
      p_location: v.location,
      p_id: v.id,
      p_banked_on: null,
      p_pence: null,
      p_reference: null,
    });
    if (error) return refuse(error, t);
    return { message: t("close.month.bank.undone") };
  });
}

export async function billPaidOut(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const v = await read(fd, paidOutSchema, t);
    const { data: id, error } = await supabase.rpc("fin_bill_paid_out", {
      p_org: ws.organisation.id,
      p_paid_out: v.id,
      p: v.bill,
    });
    if (error) return refuse(error, t);
    // Where bills are approved first, the cash is recorded when somebody approves it.
    const { data: bill } = id
      ? await supabase.rpc("fin_bill", { p_org: ws.organisation.id, p_id: id })
      : { data: null };
    const waits = (bill as { approval?: string } | null)?.approval === "waiting";
    return { message: t(waits ? "close.day.out.waits" : "close.day.out.saved") };
  });
}
