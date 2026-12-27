import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { budgetRows, type Budget, type BudgetHead, type BudgetLine } from "./budget";
import { budgetView } from "./budget-table";
import { monthsBetween } from "./months";
import { buildView, withPlaced, type Part, type PlView } from "./profit-loss";
import type { FinRow } from "./statement";

/** Every budget this person can open, newest year and version first, without amounts. */
export async function loadBudgets(ws: Workspace): Promise<BudgetHead[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_budget_list", { p_org: ws.organisation.id });
  if (error) throw new Error(`The budgets did not load (${error.code})`);
  return data as unknown as BudgetHead[];
}

/** One budget as this person may read it; null when they may not, or it does not exist. */
export const loadBudget = cache(async (ws: Workspace, id: string): Promise<Budget | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_budget", {
    p_org: ws.organisation.id,
    p_id: id,
  });
  if (error?.code === "42501" || error?.code === "22P02") return null;
  if (error) throw new Error(`The budget did not load (${error.code})`);
  return data as unknown as Budget;
});

export type PlanView = {
  view: PlView;
  /** The budget as rows, for a month that is not over (month-so-far.ts). */
  rows: FinRow[];
  /** More than one when the first month of the business's year changed. */
  budgets: { name: string; version: number }[];
  /** The rooms and covers that its sales are worked out from. */
  drivers: { month: string; driver: string; value: number }[];
};

/**
 * The approved budget for the months of a profit and loss, through the same view, so it hides the same. Null unless it has
 * every one of the months: a part of a budget beside a whole year would look like a difference.
 */
export async function loadPlan(
  ws: Workspace,
  place: string | null,
  { from, to }: { from: string; to: string },
  o: { seesPay: boolean; part: Part | null },
): Promise<PlanView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_budget_rows", {
    p_org: ws.organisation.id,
    p_location: place,
    p_from: from,
    p_to: to,
  });
  if (error) throw new Error(`The approved budget did not load (${error.code})`);
  const { budgets, rows, drivers, placed } = data as unknown as {
    budgets: { name: string; version: number }[];
    rows: Pick<BudgetLine, "area" | "line" | "month" | "amount_pence" | "status" | "source">[];
    drivers: PlanView["drivers"];
    placed: Parameters<typeof withPlaced>[1];
  };
  const has = new Set(rows.map((r) => r.month));
  if (!budgets.length || monthsBetween(from, to).some((m) => !has.has(m))) return null;
  const list = budgetRows(rows, place);
  const view = o.part
    ? buildView(list, {
        place,
        part: o.part,
        seesPay: o.seesPay,
        inUse: () => (place === null ? [] : [place]),
      })
    : budgetView(list, place, o.seesPay);
  return {
    view: withPlaced(view, placed),
    rows: list,
    budgets: budgets.map(({ name, version }) => ({ name, version })),
    drivers,
  };
}

/** The approved budget of each of up to 13 months that has one, as rows. */
export async function loadPlanMonths(
  ws: Workspace,
  place: string | null,
  { from, to }: { from: string; to: string },
): Promise<Map<string, FinRow[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_budget_rows", {
    p_org: ws.organisation.id,
    p_location: place,
    p_from: from,
    p_to: to,
  });
  if (error) throw new Error(`The approved budgets did not load (${error.code})`);
  const { rows } = data as unknown as { rows: Parameters<typeof budgetRows>[0] };
  return Map.groupBy(budgetRows(rows, place), (r) => r.month);
}

export type RotaOffer = {
  /** The database's own words when it can't be passed on; null when it can. */
  refused: string | null;
  weeks: { week_start: string; amount_pence: number; now_pence: number | null }[];
};
/** What accepting would put in the Rota. Null for somebody who can't be offered it. Nothing is changed. */
export async function loadRotaOffer(ws: Workspace, id: string): Promise<RotaOffer | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_budget_to_rota", {
    p_org: ws.organisation.id,
    p_id: id,
    p_accept: false,
  });
  if (error?.code === "22023") return { refused: error.message, weeks: [] };
  if (error) return null;
  return { refused: null, weeks: data ?? [] };
}
