"use server";

import { redirect } from "next/navigation";
import type { PostgrestError } from "@supabase/supabase-js";
import type { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import type { PermissionKey } from "@/core/permissions";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type ActionContext,
  type Translate,
} from "@/core/server-action";
import {
  billSchema,
  endCostSchema,
  lineSchema,
  regularCostSchema,
  salesSchema,
  sourceSchema,
  stepSchema,
  voidSchema,
} from "./schemas";
import { penceToInput } from "./money";
import { nextStep, parseStops, setupSteps, type FinanceSetup, type Step } from "./setup";

/** Every Finance action: module, permission, two-step sign-in, Zod, then one public.fin_* function. */
function finance(
  fd: FormData,
  permission: PermissionKey,
  fn: (ctx: ActionContext) => Promise<ActionResult | void>,
) {
  return runAction(
    fd,
    { namespace: "finance", module: "finance", permissions: [permission] },
    async (ctx) => {
      if (ctx.ws.user.aal !== "aal2") throw new ActionError(ctx.t("errors.twoStep"));
      return fn(ctx);
    },
  );
}

/** The form's fields; on a failure, the words for the part to correct. */
async function read<T extends z.ZodType>(fd: FormData, schema: T, t: Translate) {
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (parsed.success) return parsed.data as z.output<T>;
  const key = parsed.error.issues.map((i) => i.message).find((m) => /^[a-zA-Z]+$/.test(m));
  if (key) throw new ActionError(t(`errors.${key}`));
  return invalidInput();
}

/** 22023: the fin_* functions' own words, written for the person. 55P03: another save is running. */
async function refuse(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "22023") throw new ActionError(error.message);
  if (error.code === "55P03") throw new ActionError(t("errors.busy"), { retry: true });
  return throwDbError(error);
}

export async function saveBill(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let saved = "";
  const result = await finance(fd, "finance.bills", async ({ ws, supabase, t, base }) => {
    const { id, seen, ...bill } = await read(fd, billSchema, t);
    const { data, error } = await supabase.rpc("fin_save_bill", {
      p_org: ws.organisation.id,
      p: id ? { id, seen, ...bill } : bill,
    });
    if (error) return refuse(error, t);
    saved = `${base}/finance/costs?month=${bill.from_month.slice(0, 7)}&bill=${data}`;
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
    if (setup.settings?.set_up_at) return { message: t("setup.saved") };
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
