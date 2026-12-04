import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** Today's checklists for the organisation, once per request (several widgets use them). */
export const getTodaysChecklists = cache(async (orgId: string) => {
  const supabase = await createClient();
  return supabase.rpc("todays_checklists", { p_organisation_id: orgId });
});
