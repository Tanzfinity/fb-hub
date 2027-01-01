import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { can } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { Found, Links } from "./links";

/** Every company and its accounting software; null: this person may not see them. */
export const loadLinks = cache(async (ws: Workspace): Promise<Links | null> => {
  if (!can(ws, "finance.manage")) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_links", { p_org: ws.organisation.id });
  if (error?.code === "42501") return null;
  if (error) throw new Error(`The accounting software did not load (${error.code})`);
  return data as unknown as Links;
});

/** What a sign-in has found, for the person who signed in; null: it is over. */
export async function loadFound(ws: Workspace, start: string): Promise<Found | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_link_found", {
    p_org: ws.organisation.id,
    p_start: start,
  });
  if (!error) return data as unknown as Found;
  if (["22023", "42501", "P0001"].includes(error.code)) return null;
  throw new Error(`The organisations did not load (${error.code})`);
}
