import "server-only";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { CloseSetup } from "./close";
import { isDay } from "./schemas";
import type { MyTills } from "./till-count";

export async function loadCloseSetup(ws: Workspace, location: string): Promise<CloseSetup> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_close_setup", {
    p_org: ws.organisation.id,
    p_location: location,
  });
  if (error) throw new Error(`The daily close set-up did not load (${error.code})`);
  return data as unknown as CloseSetup;
}

/** The tills this person may count, for one day; an address with anything but a day is today. */
export async function loadMyTills(ws: Workspace, day: unknown): Promise<MyTills> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_my_tills", {
    p_org: ws.organisation.id,
    p_day: typeof day === "string" && isDay(day) ? day : null,
  });
  if (error) throw new Error(`The tills did not load (${error.code})`);
  return data as unknown as MyTills;
}
