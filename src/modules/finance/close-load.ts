import "server-only";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { CloseSetup } from "./close";

export async function loadCloseSetup(ws: Workspace, location: string): Promise<CloseSetup> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_close_setup", {
    p_org: ws.organisation.id,
    p_location: location,
  });
  if (error) throw new Error(`The daily close set-up did not load (${error.code})`);
  return data as unknown as CloseSetup;
}
