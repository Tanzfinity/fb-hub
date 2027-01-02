import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { can } from "@/core/tenancy";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { LeftOut } from "./accounts-words";
import type { AccountsPlace } from "./link-compare";
import type { ReadAccount, Waiting } from "./link-read";

/** Each connected company and what was read of it; null: this person doesn't manage Finance for the whole business. */
export const loadWaiting = cache(async (ws: Workspace): Promise<Waiting | null> => {
  if (!can(ws, "finance.manage")) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_link_waiting", { p_org: ws.organisation.id });
  // not there before its migration is: then nothing is connected either
  if (error?.code === "42501" || error?.code === "PGRST202") return null;
  if (error)
    throw new Error(`The figures from the accounting software did not load (${error.code})`);
  return data as unknown as Waiting;
});

/** The accounts of one month that was read, each with its saved match. Only for people who can see pay. */
export async function loadReadAccounts(ws: Workspace, read: string): Promise<ReadAccount[]> {
  const supabase = await createClient();
  const { data, error } = await fetchAll((from, to) =>
    supabase
      .rpc("fin_link_read_accounts", { p_org: ws.organisation.id, p_read: read })
      .order("name")
      .order("account_key")
      .order("location_id")
      .range(from, to),
  );
  if (error || !data) throw new Error(`The accounts did not load (${error?.code ?? "no data"})`);
  return data as ReadAccount[];
}

export type FromLink = AccountsPlace & { import_id: string };
/**
 * Where accounts that count came from the accounting software. Null: it could not be asked. The figures on the page stand
 * without it, so they are shown and the page says that it doesn't know.
 */
export const loadFromLink = cache(
  async (ws: Workspace, month: string | null): Promise<FromLink[] | null> => {
    const supabase = await createClient();
    const { data, error } = await fetchAll((from, to) =>
      supabase
        .rpc("fin_link_places", {
          p_org: ws.organisation.id,
          ...(month ? { p_month: month } : {}),
        })
        .order("import_id")
        .range(from, to),
    );
    // not there before its migration is: then nothing came from it either
    if (error?.code === "PGRST202") return [];
    return error || !data ? null : data;
  },
);

/** Whole months, both counted. */
export type Period = { from: string; to: string };
const askLeftOut = cache(
  async (ws: Workspace, from: string, to: string): Promise<LeftOut[] | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("fin_link_left_out", {
      p_org: ws.organisation.id,
      p_from: from,
      p_to: to,
    });
    // not there before its migration is: then no bills are kept there either
    if (error?.code === "PGRST202") return [];
    return error || !data ? null : data;
  },
);
/**
 * Months whose profit is without bills that are only in the accounting software, for every period a page shows or compares
 * with, each of at most 13 months. Null: it could not be asked. The page stays and says so: never a profit without a word.
 */
export async function loadLeftOut(ws: Workspace, ...periods: Period[]): Promise<LeftOut[] | null> {
  const lists = await Promise.all(periods.map((p) => askLeftOut(ws, p.from, p.to)));
  return lists.some((l) => l === null) ? null : lists.flatMap((l) => l ?? []);
}
