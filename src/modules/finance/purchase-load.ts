import "server-only";
import { cache } from "react";
import type { PostgrestError } from "@supabase/supabase-js";
import type { Workspace } from "@/core/tenancy";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { PayState } from "./payments";
import type { PurchaseKind, RepairAnswers, Stage } from "./purchases";
import type { Area } from "./statement";

/** Big purchases and what the business owns, as the person who asks may read them. */

type Rows<F extends "fin_purchases" | "fin_assets" | "fin_purchase_bills"> =
  Database["public"]["Functions"][F]["Returns"][number];
export type PurchaseItem = Rows<"fin_purchases"> & { stage: Stage; kind: PurchaseKind; area: Area };
export type OwnedItem = Rows<"fin_assets"> & { area: Area };
export type LinkableBill = Rows<"fin_purchase_bills">;

export type BudgetedPurchase = {
  id: string;
  name: string;
  month: string;
  area: Area;
  amount_pence: number;
  location_id: string | null;
  /** The purchase that was started from this line. */
  purchase_id: string | null;
};
export type PurchaseYear = {
  /** The first day of the business's year. */
  year: string;
  whole: boolean;
  assets_from: string | null;
  payments_from: string | null;
  capex_min_pence: number;
  /** null: no budget is approved for this year. */
  total: number | null;
  /** The approved budget is for the whole business, and was not read here. */
  whole_budget: boolean;
  /** For all properties: how many have no approved budget. */
  without: number;
  /** The properties that this person covers, not only a department of them. */
  locations: string[];
  items: BudgetedPurchase[];
};

export type PurchaseDetail = {
  id: string;
  location_id: string | null;
  company_id: string;
  name: string;
  area: Area;
  reason: string | null;
  kind: PurchaseKind;
  stage: Stage;
  planned_month: string;
  needed_by: string | null;
  cost_pence: number;
  vat_pence: number | null;
  contingency_pence: number;
  yearly_benefit_pence: number | null;
  benefit_how: string | null;
  today_pence: number | null;
  life_months: number | null;
  budget_item_id: string | null;
  repair_answers: RepairAnswers | null;
  repair_choice_reason: string | null;
  look_back_by: string | null;
  look_back_name: string | null;
  approved_pence: number | null;
  approved_by: string | null;
  approved_at: string | null;
  approved_alone: boolean;
  more_pence: number | null;
  more_reason: string | null;
  more_by: string | null;
  expected_by: string | null;
  expected_at: string | null;
  expected_typed: boolean;
  in_use_from: string | null;
  asked_by: string | null;
  asked_at: string | null;
  budget_pence: number | null;
  revision: number;
  cost: {
    billed: number;
    on_order: number;
    still_needed: number;
    expected: number;
    paid: number | null;
  };
  can_change: boolean;
  /** own: somebody else has to. alone: nobody else can. */
  can_approve: "none" | "yes" | "own" | "alone";
  can_approve_more: "none" | "yes" | "own" | "alone";
  quotes: { supplier_name: string; net_pence: number; note: string | null; chosen: boolean }[];
  orders: {
    id: string;
    supplier_name: string;
    net_pence: number;
    vat_pence: number;
    ordered_on: string;
    pay_on: string | null;
    ended_how: "finished" | "cancelled" | null;
    billed_pence: number;
  }[];
  bills: {
    id: string;
    supplier_name: string;
    reference: string | null;
    bill_date: string;
    net_pence: number;
    is_credit: boolean;
    order_id: string | null;
    pay_state: PayState | null;
  }[];
  steps: {
    step: string;
    at: string;
    by: string | null;
    reason: string | null;
    amount_pence: number | null;
  }[];
  reviews: {
    months: number;
    benefit_pence: number;
    note: string | null;
    at: string;
    by: string | null;
  }[];
};

export type CapexCheck = {
  purchases: number;
  /** Items without the day they were bought. */
  without_day: number;
  opening: number | null;
  closing: number | null;
  depreciation: number | null;
  gone: number | null;
  saved_at: string | null;
  saved_by: string | null;
};

function must<T>(
  what: string,
  { data, error }: { data: T | null; error: PostgrestError | null },
): T {
  if (error || data === null) throw new Error(`${what} did not load (${error?.code ?? "no data"})`);
  return data;
}

/** The year that holds `day` (null: today), with what its approved budget planned to buy. */
export async function loadPurchaseYear(
  ws: Workspace,
  place: string | null,
  day: string | null,
): Promise<PurchaseYear> {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_purchase_budget", {
    p_org: ws.organisation.id,
    p_location: place,
    p_year: day,
  });
  return must("The purchases in the budget", result) as unknown as PurchaseYear;
}

export async function loadPurchases(
  ws: Workspace,
  place: string | null,
  year: string,
): Promise<PurchaseItem[]> {
  const supabase = await createClient();
  const result = await fetchAll((from, to) =>
    supabase
      .rpc("fin_purchases", { p_org: ws.organisation.id, p_location: place, p_year: year })
      .order("planned_month")
      .order("name")
      .order("id")
      .range(from, to),
  );
  return must("The purchases", result) as PurchaseItem[];
}

/** null: it does not exist, or belongs to a property that this person does not cover. */
export const loadPurchase = cache(
  async (ws: Workspace, id: string): Promise<PurchaseDetail | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("fin_purchase", {
      p_org: ws.organisation.id,
      p_id: id,
    });
    if (error && ["22023", "22P02", "42501"].includes(error.code)) return null;
    return must("The purchase", { data, error }) as unknown as PurchaseDetail;
  },
);

export async function loadLinkableBills(ws: Workspace, id: string): Promise<LinkableBill[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_purchase_bills", { p_org: ws.organisation.id, p_id: id });
  return must("The bills", result);
}

export async function loadOwned(ws: Workspace, place: string | null): Promise<OwnedItem[]> {
  const supabase = await createClient();
  const result = await fetchAll((from, to) =>
    supabase
      .rpc("fin_assets", { p_org: ws.organisation.id, p_location: place })
      .order("gone_on", { nullsFirst: true })
      .order("in_use_from", { ascending: false })
      .order("name")
      .order("id")
      .range(from, to),
  );
  return must("What the business owns", result) as OwnedItem[];
}

export async function loadCapexCheck(
  ws: Workspace,
  company: string,
  year: string,
): Promise<CapexCheck> {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_capex_check", {
    p_org: ws.organisation.id,
    p_company: company,
    p_year: year,
  });
  return must("The check with the accounts", result) as unknown as CapexCheck;
}
