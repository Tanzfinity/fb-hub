import "server-only";
import { cache } from "react";
import type { PostgrestError } from "@supabase/supabase-js";
import type { Workspace } from "@/core/tenancy";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { MonthRow } from "./missing";
import type { FinanceSetup } from "./setup";

type Rows<F extends "fin_bills" | "fin_regular_costs" | "fin_sales"> =
  Database["public"]["Functions"][F]["Returns"][number];
export type Bill = Rows<"fin_bills">;
export type RegularCost = Rows<"fin_regular_costs">;
export type TypedSales = Rows<"fin_sales">;

/** Nothing here is shown as empty when it failed to load: a missing list would read as "no costs". */
function must<T>(
  what: string,
  { data, error }: { data: T | null; error: PostgrestError | null },
): T {
  if (error || data === null) throw new Error(`${what} did not load (${error?.code ?? "no data"})`);
  return data;
}

/** The set-up and the properties this person can use in Finance. */
export const loadSetup = cache(async (ws: Workspace): Promise<FinanceSetup> => {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_setup", { p_org: ws.organisation.id });
  return must("The Finance set-up", result) as unknown as FinanceSetup;
});

/**
 * What each line of a month is, without the amounts: the start page never holds a figure, so it cannot show pay
 * or profit by accident. Null while another request is working the month out.
 */
export async function loadMonthRows(
  ws: Workspace,
  setup: FinanceSetup,
  month: string,
): Promise<MonthRow[] | null> {
  const supabase = await createClient();
  const places = setup.whole_business ? [null] : setup.locations.map((l) => l.id);
  const results = await Promise.all(
    places.map((place) =>
      fetchAll((from, to) =>
        supabase
          .rpc("fin_profit_and_loss", {
            p_org: ws.organisation.id,
            p_location: place,
            p_from: month,
            p_to: month,
          })
          .order("location_id")
          .order("line")
          .order("area")
          .range(from, to),
      ),
    ),
  );
  if (results.some((r) => r.error?.code === "55P03")) return null;
  return results
    .flatMap((r) => must("The month", r))
    .map(({ location_id, area, line, status, source }) => ({
      location_id,
      area,
      line,
      status,
      source,
    }));
}

/** Bills that count in a month, newest first: every property the person covers, or one. */
export async function loadBills(ws: Workspace, location: string | null, month: string) {
  const supabase = await createClient();
  const result = await fetchAll<Bill>((from, to) =>
    supabase
      .rpc("fin_bills", {
        p_org: ws.organisation.id,
        p_location: location,
        p_from: month,
        p_to: month,
      })
      .order("bill_date", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return must("The bills", result);
}

export async function loadRegularCosts(ws: Workspace, location: string | null) {
  const supabase = await createClient();
  const result = await fetchAll<RegularCost>((from, to) =>
    supabase
      .rpc("fin_regular_costs", { p_org: ws.organisation.id, p_location: location })
      .order("name")
      .order("from_month", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return must("The monthly costs", result);
}

/** Sales typed for one property: at most five a month. */
export async function loadSales(ws: Workspace, location: string, from: string, to: string) {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_sales", {
    p_org: ws.organisation.id,
    p_location: location,
    p_from: from,
    p_to: to,
  });
  return must("The sales", result);
}
