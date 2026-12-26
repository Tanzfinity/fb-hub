"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/core/action-result";
import { ActionError } from "@/core/server-action";
import { londonToday } from "@/core/time";
import type { Json } from "@/lib/supabase/database.types";
import { readAmountSheet, SpreadsheetError } from "@/lib/spreadsheet";
import { finance, read, refuse } from "./action-tools";
import { yearMonths, type Budget } from "./budget";
import { changedLines, readBudgetSheet } from "./budget-file";
import {
  askSchema,
  assumptionsSchema,
  budgetLineSchema,
  deleteBudgetSchema,
  importBudgetSchema,
  moveSchema,
  purchaseSchema,
  readySchema,
  startSchema,
  toRotaSchema,
} from "./budget-schemas";
import { bringUpToDate, loadSetup } from "./data";
import { ACCOUNTS_MAX_BYTES } from "./import/parse";
import { addMonths, monthOf } from "./months";
import type { Say } from "./pl-words";

const MAX_ROWS = 1_000;

export async function startBudget(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let made = "";
  const result = await finance(fd, "finance.budget", async ({ ws, supabase, t, base }) => {
    const v = await read(fd, startSchema, t);
    const p_org = ws.organisation.id;
    if (v.from === "year_before" || v.from === "two_years_before") {
      // The months it starts from are worked out one by one first: together they can take longer than one request may.
      const setup = await loadSetup(ws);
      const first = `${v.year}-${String(setup.settings.year_start_month).padStart(2, "0")}-01`;
      const now = monthOf(londonToday());
      const back = v.from === "year_before" ? [-12, -24] : [-24];
      const months = yearMonths(first).flatMap(
        (m) => back.map((n) => addMonths(m, n)).find((x) => x < now) ?? [],
      );
      await bringUpToDate(supabase, p_org, [v.locationId], [...new Set(months)]);
    }
    const { data, error } = await supabase.rpc("fin_start_budget", {
      p_org,
      p: {
        location_id: v.locationId,
        year: v.year,
        name: v.name,
        from: v.from,
        budget_id: v.budgetId,
        reason: v.reason,
      },
    });
    if (error) return refuse(error, t);
    made = `${base}/finance/budgets/${data}${v.from === "file" ? "#import" : ""}`;
  });
  if (made) redirect(made);
  return result;
}

export async function saveBudgetLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.budget", async ({ ws, supabase, t }) => {
    const { id, line, replace } = await read(fd, budgetLineSchema, t);
    const { error } = await supabase.rpc("fin_save_budget_lines", {
      p_org: ws.organisation.id,
      p_id: id,
      p_lines: [line] as Json,
      p_replace_hidden: replace,
    });
    if (error) return refuse(error, t);
    return { message: t("remove" in line ? "budgets.form.removed" : "budgets.form.saved") };
  });
}

export async function saveBudgetAssumptions(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.budget", async ({ ws, supabase, t }) => {
    const { id, p } = await read(fd, assumptionsSchema, t);
    const { error } = await supabase.rpc("fin_save_budget_assumptions", {
      p_org: ws.organisation.id,
      p_id: id,
      p,
    });
    if (error) return refuse(error, t);
  });
}

export async function saveBudgetPurchase(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.budget", async ({ ws, supabase, t }) => {
    const { id, p } = await read(fd, purchaseSchema, t);
    const { error } = await supabase.rpc("fin_save_budget_purchase", {
      p_org: ws.organisation.id,
      p_id: id,
      p,
    });
    if (error) return refuse(error, t);
    return { message: t("remove" in p ? "budgets.purchases.removed" : "budgets.purchases.saved") };
  });
}

export async function askBudgetPart(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.budget", async ({ ws, supabase, t }) => {
    const v = await read(fd, askSchema, t);
    const { error } = await supabase.rpc("fin_ask_budget_part", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_area: v.area,
      p_department: v.department,
      p_person: v.person,
    });
    if (error) return refuse(error, t);
    return { message: t(v.person ? "budgets.parts.asked" : "budgets.parts.removed") };
  });
}

export async function readyBudgetPart(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.budget", async ({ ws, supabase, t }) => {
    const v = await read(fd, readySchema, t);
    const { error } = await supabase.rpc("fin_ready_budget_part", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_area: v.area,
      p_ready: v.ready,
      p_seen: v.seen,
    });
    if (error) return refuse(error, t);
    return { message: t(v.ready ? "budgets.parts.marked" : "budgets.parts.reopened") };
  });
}

const MOVES = {
  send: { to: "sent", needs: "finance.budget", words: "sent" },
  takeBack: { to: "draft", needs: "finance.budget", words: "takenBack" },
  return: { to: "draft", needs: "finance.approve_budget", words: "returnedDone" },
  approve: { to: "approved", needs: "finance.approve_budget", words: "approved" },
} as const;

/** Sending, taking back, returning and approving. The database decides who may, and what an approval has to confirm. */
export async function moveBudget(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const step = MOVES[String(fd.get("to")) as keyof typeof MOVES] ?? MOVES.approve;
  return finance(fd, step.needs, async ({ ws, supabase, t }) => {
    const v = await read(fd, moveSchema, t);
    const { error } = await supabase.rpc("fin_move_budget", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_to: step.to,
      p_reason: v.reason,
      p_confirm: v.confirm,
      p_seen: v.seen,
    });
    if (error) return refuse(error, t);
    return { message: t(`budgets.move.${step.words}`) };
  });
}

export async function deleteBudget(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let gone = "";
  const result = await finance(fd, "finance.budget", async ({ ws, supabase, t, base }) => {
    const v = await read(fd, deleteBudgetSchema, t);
    const { error } = await supabase.rpc("fin_delete_budget", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_seen: v.seen,
    });
    if (error) return refuse(error, t);
    gone = `${base}/finance/budgets`;
  });
  if (gone) redirect(gone);
  return result;
}

/** A person accepts the offer: the wages of an approved budget become weekly budgets in the Rota. */
export async function budgetToRota(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, ["finance.budget", "pay.manage"], async ({ ws, supabase, t }) => {
    const v = await read(fd, toRotaSchema, t);
    const { error } = await supabase.rpc("fin_budget_to_rota", {
      p_org: ws.organisation.id,
      p_id: v.id,
      p_accept: true,
      p_replace: v.replace,
    });
    if (error) return refuse(error, t);
    return { message: t("budgets.rota.done") };
  });
}

/** The lines of a spreadsheet that differ, saved together or not at all. Nothing of the file is kept. */
export async function importBudget(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.budget", async ({ ws, supabase, t }) => {
    const { id, file } = await read(fd, importBudgetSchema, t);
    const say = (key: string, names: string[] = []) =>
      new ActionError(t(`budgets.import.${key}`, { names: names.slice(0, 10).join("; ") }));
    if (file.size > ACCOUNTS_MAX_BYTES) throw say("tooBig");
    let sheet: Awaited<ReturnType<typeof readAmountSheet>>;
    try {
      sheet = await readAmountSheet(file, MAX_ROWS);
    } catch (e) {
      throw say(e instanceof SpreadsheetError && e.code === "tooBig" ? "tooBig" : "unreadable");
    }
    const p_org = ws.organisation.id;
    const { data, error } = await supabase.rpc("fin_budget", { p_org, p_id: id });
    if (error) return refuse(error, t);
    const budget = data as unknown as Budget;
    const found = readBudgetSheet(t as unknown as Say, sheet.rows, yearMonths(budget.year_start));
    if ("problem" in found) throw say(found.problem, "names" in found ? found.names : []);
    const lines = changedLines(budget, found.lines);
    if (!lines.length) return { message: t("budgets.import.nothing") };
    const { error: refused } = await supabase.rpc("fin_save_budget_lines", {
      p_org,
      p_id: id,
      p_lines: lines.map((l) => ({ ...l, how: "typed" })),
    });
    if (refused) return refuse(refused, t);
    const names = lines.map((l) => `${t(`lines.${l.line}`)} (${t(`areas.${l.area}`)})`);
    return {
      message: t("budgets.import.done", { count: lines.length, lines: names.join(", ") }),
    };
  });
}
