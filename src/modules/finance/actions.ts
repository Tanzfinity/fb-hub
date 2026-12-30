"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/core/action-result";
import { formatDate } from "@/core/time";
import { finance, read, refuse, staysHidden } from "./action-tools";
import {
  billSchema,
  closedDaysSchema,
  closeSchema,
  endCostSchema,
  lineSchema,
  nothingSpentSchema,
  openDaySchema,
  owedSchema,
  payBillsSchema,
  paymentsFromSchema,
  regularCostSchema,
  releaseSchema,
  reopenSchema,
  salesSchema,
  sourceSchema,
  stepSchema,
  undoPaymentSchema,
  useCreditSchema,
  voidSchema,
} from "./schemas";
import { penceToInput } from "./money";
import { formatMonth } from "./months";
import { nextStep, parseStops, setupSteps, type FinanceSetup, type Step } from "./setup";

export async function saveBill(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let saved = "";
  const result = await finance(fd, "finance.bills", async ({ ws, supabase, t, base }) => {
    const { id, seen, ...bill } = await read(fd, billSchema, t);
    const { data, error } = await supabase.rpc("fin_save_bill", {
      p_org: ws.organisation.id,
      p: id ? { id, seen, ...bill } : bill,
    });
    // Nothing is saved yet: the form asks whether it is another bill.
    if (error?.details === "same_bill")
      return { status: "error", message: error.message, data: "same" };
    if (error) return refuse(error, t);
    // Joined to a delivery: what the bill says is compared next.
    saved = `${base}/finance/costs/${data}${"deliveries" in bill ? "?check=1" : ""}`;
  });
  if (saved) redirect(saved);
  return result;
}

export async function voidBill(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { id, reason } = await read(fd, voidSchema, t);
    const { error } = await supabase.rpc("fin_void_bill", {
      p_org: ws.organisation.id,
      p_id: id,
      p_reason: reason,
    });
    if (error) return refuse(error, t);
    return { message: t("costs.voided") };
  });
}

/** Records payments that somebody made, all of them or none. Taventra never sends money. */
export async function payBills(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { paidOn, method, reference, items } = await read(fd, payBillsSchema, t);
    const { data, error } = await supabase.rpc("fin_pay_bills", {
      p_org: ws.organisation.id,
      p_paid_on: paidOn,
      p_method: method,
      p_reference: reference,
      p_items: items,
    });
    if (error) return refuse(error, t);
    return {
      message: fd.get("back") ? t("costs.pay.savedBack") : t("costs.pay.saved", { count: data }),
    };
  });
}

export async function useCredit(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { credit, bill, amount, creditSeen, billSeen } = await read(fd, useCreditSchema, t);
    const { error } = await supabase.rpc("fin_use_credit", {
      p_org: ws.organisation.id,
      p_credit: credit,
      p_bill: bill,
      p_amount: amount!,
      p_credit_seen: creditSeen,
      p_bill_seen: billSeen,
    });
    if (error) return refuse(error, t);
    return { message: t("costs.credit.saved") };
  });
}

export async function undoPayment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { id, reason } = await read(fd, undoPaymentSchema, t);
    const { error } = await supabase.rpc("fin_reverse_payment", {
      p_org: ws.organisation.id,
      p_id: id,
      p_reason: reason,
    });
    if (error) return refuse(error, t);
    return { message: t("costs.undo.saved") };
  });
}

/** A bill from before payments were recorded counts as paid, unless somebody says otherwise. */
export async function setOwed(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { id, owed } = await read(fd, owedSchema, t);
    const { error } = await supabase.rpc("fin_mark_unpaid", {
      p_org: ws.organisation.id,
      p_bill: id,
      p_owed: owed,
    });
    if (error) return refuse(error, t);
    return { message: t(owed ? "costs.owed.savedOwed" : "costs.owed.savedPaid") };
  });
}

export async function savePaymentsFrom(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const { paymentsFrom } = await read(fd, paymentsFromSchema, t);
    const { error } = await supabase.rpc("fin_save_settings", {
      p_org: ws.organisation.id,
      p: { payments_from: paymentsFrom },
    });
    if (error) return refuse(error, t);
    return { message: t("setup.saved") };
  });
}

export async function saveRegularCost(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let saved = "";
  const result = await finance(fd, "finance.bills", async ({ ws, supabase, t, base }) => {
    const { id, ...cost } = await read(fd, regularCostSchema, t);
    const { data, error } = await supabase.rpc("fin_save_regular_cost", {
      p_org: ws.organisation.id,
      p: id ? { id, ...cost } : cost,
    });
    if (error) return refuse(error, t);
    saved = `${base}/finance/costs?tab=monthly&cost=${data}`;
  });
  if (saved) redirect(saved);
  return result;
}

export async function endRegularCost(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { id, lastMonth } = await read(fd, endCostSchema, t);
    const { error } = await supabase.rpc("fin_end_regular_cost", {
      p_org: ws.organisation.id,
      p_id: id,
      p_to_month: lastMonth,
    });
    if (error) return refuse(error, t);
    return { message: t("costs.ended") };
  });
}

/**
 * One amount for each type of sales. Each is its own save, so a refusal says what was saved before it. `data.saved`
 * has the boxes that were saved: the form compares with those from then on.
 */
export async function saveSales(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { location_id, month, changes } = await read(fd, salesSchema, t);
    const names: string[] = [];
    const saved: Record<string, string> = {};
    for (const { figure, pence, was } of changes) {
      const { error } = await supabase.rpc("fin_save_sales", {
        p_org: ws.organisation.id,
        p_location: location_id,
        p_figure: figure,
        p_month: month,
        p_net_pence: pence,
        p_was_pence: was,
      });
      const name = t(`figures.${figure}`);
      if (error && names.length) {
        const reason =
          error.code === "22023"
            ? error.message
            : t(error.code === "55P03" ? "errors.busy" : "sales.failed");
        const message = t("sales.partly", { name, reason, saved: names.join(", ") });
        return { status: "error", message, data: { saved } };
      }
      // Returned, not thrown: the page is brought up to date, so the form can show the amount that is saved now.
      if (error?.code === "22023")
        return {
          status: "error",
          message: t("sales.refused", { name, reason: error.message }),
          data: { saved },
        };
      if (error) return refuse(error, t);
      names.push(name);
      saved[figure] = penceToInput(pence);
    }
    return {
      message: t(names.length ? "sales.saved" : "sales.nothingChanged"),
      data: { saved },
    };
  });
}

/**
 * One question of the set-up. Goes on to the next question without an answer, back for one that was skipped, and
 * marks the set-up as finished when none is left. Afterwards a change stays where it is.
 */
export async function saveSetupStep(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let next = "";
  const result = await finance(fd, "finance.manage", async ({ ws, supabase, t, base }) => {
    const answer = await read(fd, stepSchema, t);
    const p_org = ws.organisation.id;
    const { error } = await supabase.rpc("fin_save_settings", { p_org, p: answer });
    if (error) return refuse(error, t);
    const { data, error: unread } = await supabase.rpc("fin_setup", { p_org });
    if (unread) return refuse(unread, t);
    const setup = data as unknown as FinanceSetup;
    if (setup.settings?.set_up_at || !("step_done" in answer)) return { message: t("setup.saved") };
    const steps = setupSteps(setup);
    const done = new Set(setup.settings?.steps_done);
    const step =
      steps.slice(steps.indexOf(answer.step_done as Step) + 1).find((s) => !done.has(s)) ??
      nextStep(setup);
    if (step) {
      next = `${base}/finance/setup?step=${step}`;
      return;
    }
    const { error: unfinished } = await supabase.rpc("fin_save_settings", {
      p_org,
      p: { set_up: true },
    });
    if (unfinished) return refuse(unfinished, t);
    next = `${base}/finance`;
  });
  if (next) redirect(next);
  return result;
}

/**
 * Who counts a figure. When typed amounts would stop counting, or choices with a later start would be replaced,
 * `data` lists them until it is confirmed.
 */
export async function saveSource(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const s = await read(fd, sourceSchema, t);
    const { error } = await supabase.rpc("fin_set_source", {
      p_org: ws.organisation.id,
      p_location: s.location_id,
      p_figure: s.figure,
      p_owner: s.owner,
      p_provider: s.provider,
      p_from: s.from,
      p_confirm_stops: s.confirm,
    });
    const stops = error ? parseStops(error) : null;
    if (stops) return { status: "error", message: error!.message, data: stops };
    if (error) return refuse(error, t);
    return { message: t("setup.saved") };
  });
}

/** Whether a cost line is entered at a property, not used, or covered by a cost of the whole business. */
export async function saveLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const l = await read(fd, lineSchema, t);
    const { error } = await supabase.rpc("fin_set_not_used", {
      p_org: ws.organisation.id,
      p_location: l.location_id,
      p_line: l.line,
      p_state: l.state,
      p_from: l.from,
      p_confirm_later: l.confirm,
    });
    const stops = error ? parseStops(error) : null;
    if (stops) return { status: "error", message: error!.message, data: stops };
    if (error) return refuse(error, t);
    return { message: t("setup.saved") };
  });
}

/** Locks the figures of one place and month. The database refuses it while something is missing. */
/** The database takes `hidden` only when it is what the release tells, so this says what is stored. */
const closedWords = <K extends string>(hidden: string | null, key: K) =>
  hidden === null ? key : (`${key}${hidden.startsWith("partly") ? "Partly" : "Hidden"}` as const);

export async function closeMonth(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, month, reason, confirmDays, confirmOpenDays, hidden } = await read(
      fd,
      closeSchema,
      t,
    );
    const { error } = await supabase.rpc("fin_set_month_status", {
      p_org: ws.organisation.id,
      p_location: locationId,
      p_month: month,
      p_status: "locked",
      p_reason: reason,
      p_confirm_missing_days: confirmDays,
      p_confirm_open_days: confirmOpenDays,
      p_hidden: hidden,
    });
    if (error) return staysHidden(error, t) ?? refuse(error, t);
    return { message: t(`pl.close.${closedWords(hidden, "closed")}`) };
  });
}

export async function reopenMonth(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, ["finance.bills", "finance.manage"], async ({ ws, supabase, t }) => {
    const { locationId, month, reason } = await read(fd, reopenSchema, t);
    const { error } = await supabase.rpc("fin_set_month_status", {
      p_org: ws.organisation.id,
      p_location: locationId,
      p_month: month,
      p_status: "open",
      p_reason: reason,
    });
    if (error) return refuse(error, t);
    return { message: t("pl.close.reopened") };
  });
}

/** Gives people with "See wage totals" the wages of a closed month. The database checks for pay access. */
export async function releaseWages(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, month, hidden } = await read(fd, releaseSchema, t);
    const { error } = await supabase.rpc("fin_release_wages", {
      p_org: ws.organisation.id,
      p_location: locationId,
      p_month: month,
      p_hidden: hidden,
    });
    if (error) return staysHidden(error, t) ?? refuse(error, t);
    return { message: t(`pl.close.${closedWords(hidden, "released")}`) };
  });
}

/** Days on which a property was closed, so nobody asks for their takings. Each is its own save. */
export async function saveClosedDays(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, reason, days } = await read(fd, closedDaysSchema, t);
    let saved = 0;
    for (const day of days) {
      const { error } = await supabase.rpc("fin_set_closed_day", {
        p_org: ws.organisation.id,
        p_location: locationId,
        p_day: day,
        p_reason: reason,
      });
      if (error && saved)
        // Returned, not thrown: the page is brought up to date with the days that were saved.
        return {
          status: "error",
          message: t("pl.closedDays.partly", {
            saved,
            day: formatDate(day),
            reason: error.code === "22023" ? error.message : t("errors.busy"),
          }),
        };
      if (error) return refuse(error, t);
      saved++;
    }
    return { message: t("pl.closedDays.saved") };
  });
}

export async function reopenDay(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, day } = await read(fd, openDaySchema, t);
    const { error } = await supabase.rpc("fin_set_closed_day", {
      p_org: ws.organisation.id,
      p_location: locationId,
      p_day: day,
      p_reason: null,
    });
    if (error) return refuse(error, t);
    return { message: t("pl.closedDays.undone", { day: formatDate(day) }) };
  });
}

/** A budgeted cost was really £0 this month, so that it counts as entered; or that was a mistake. */
export async function sayNothingSpent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.bills", async ({ ws, supabase, t }) => {
    const { locationId, month, line, undo } = await read(fd, nothingSpentSchema, t);
    const { error } = await supabase.rpc("fin_set_nothing_spent", {
      p_org: ws.organisation.id,
      p_location: locationId,
      p_line: line,
      p_month: month,
      p_nothing: !undo,
    });
    if (error) return refuse(error, t);
    const words = { line: t(`lines.${line}`), month: formatMonth(month) };
    return { message: t(undo ? "start.nothingUndone" : "start.nothingSaved", words) };
  });
}
