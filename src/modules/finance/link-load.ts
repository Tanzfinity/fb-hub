import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { can } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { AccountsToSort } from "./link-money";
import type { Found, FoundNow, Links } from "./links";

/** Every company and its accounting software; null: this person may not see them. */
export const loadLinks = cache(async (ws: Workspace): Promise<Links | null> => {
  if (!can(ws, "finance.manage")) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_links", { p_org: ws.organisation.id });
  // not there before its migration is
  if (error?.code === "42501" || error?.code === "PGRST202") return null;
  if (error) throw new Error(`The accounting software did not load (${error.code})`);
  return data as unknown as Links;
});

/** The bank accounts that somebody has to say something about: only names, and only for who has the cash flow. */
export async function loadAccountsToSort(ws: Workspace): Promise<AccountsToSort[]> {
  if (!can(ws, "finance.cash")) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_link_accounts", { p_org: ws.organisation.id });
  if (error?.code === "42501" || error?.code === "PGRST202") return [];
  if (error) throw new Error(`The bank accounts did not load (${error.code})`);
  return data as unknown as AccountsToSort[];
}

/** What a sign-in has found, for the person who signed in. */
export async function loadFound(ws: Workspace, start: string): Promise<FoundNow> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_link_found", {
    p_org: ws.organisation.id,
    p_start: start,
  });
  if (!error) return data as unknown as Found;
  if (error.hint === "fin_link_chosen") return "chosen";
  if (["22023", "42501", "P0001"].includes(error.code)) return "over";
  throw new Error(`The organisations did not load (${error.code})`);
}
