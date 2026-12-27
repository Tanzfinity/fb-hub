import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { MoneyHeld } from "./money-held";

/** The one way to the money held: the page and its download. */
export const loadHeld = cache(
  async (ws: Workspace, place: string | null, month: string): Promise<MoneyHeld> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("fin_money_held", {
      p_org: ws.organisation.id,
      p_location: place,
      p_month: month,
    });
    if (error) throw new Error(`The money held did not load (${error.code})`);
    return data as unknown as MoneyHeld;
  },
);
