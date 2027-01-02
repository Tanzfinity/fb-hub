import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { can } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { BillSending, Sends } from "./sends";

/** "This bill in Xero"; null: its company sends nothing there and never did, or this person may not see it. */
export const loadSending = cache(
  async (ws: Workspace, bill: string): Promise<BillSending | null> => {
    if (!can(ws, "finance.view")) return null;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("fin_bill_sending", {
      p_org: ws.organisation.id,
      p_bill: bill,
    });
    if (error?.code === "42501" || error?.code === "22023") return null;
    if (error) throw new Error(`The bill in the accounting software did not load (${error.code})`);
    return data as unknown as BillSending | null;
  },
);

/** "Bills and Xero", for one property or all of them; null as above. */
export const loadSends = cache(
  async (ws: Workspace, location: string | null): Promise<Sends | null> => {
    if (!can(ws, "finance.view")) return null;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("fin_sends", {
      p_org: ws.organisation.id,
      p_location: location ?? undefined,
    });
    if (error?.code === "42501") return null;
    if (error) throw new Error(`The bills in the accounting software did not load (${error.code})`);
    return data as unknown as Sends | null;
  },
);
