import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { CashFlow, CashSetup } from "./cash-setup";

/** The bank balances, what is expected and what the cash flow is set up with, for one company. */

const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

const load = cache(
  async (org: string, what: "fin_cash_flow" | "fin_cash_setup", company: string | null) => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc(what, { p_org: org, p_company: company });
    // A company that is not (or no longer) in this business: the first one instead.
    if (error?.code === "22023" && company)
      return supabase.rpc(what, { p_org: org, p_company: null });
    return { data, error };
  },
);

/** null: another request is working the months out, or there were too many of them for one visit (57014). */
export async function loadCashFlow(ws: Workspace, company: unknown): Promise<CashFlow | null> {
  const { data, error } = await load(
    ws.organisation.id,
    "fin_cash_flow",
    isId(company) ? company : null,
  );
  if (error?.code === "55P03" || error?.code === "57014") return null;
  if (error) throw new Error(`The cash flow could not be loaded: ${error.message}`);
  return data as unknown as CashFlow;
}
export async function loadCashSetup(ws: Workspace, company: unknown): Promise<CashSetup> {
  const { data, error } = await load(
    ws.organisation.id,
    "fin_cash_setup",
    isId(company) ? company : null,
  );
  if (error) throw new Error(`The cash set-up could not be loaded: ${error.message}`);
  return data as unknown as CashSetup;
}
