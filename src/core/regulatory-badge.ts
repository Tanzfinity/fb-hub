import "server-only";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";

/** Whether the header shows the Regulatory Intelligence button (module on and regulatory.view). */
export function showsRegulatory(workspace: Workspace): boolean {
  return (
    workspace.enabledModules.has("regulatory_intelligence") && can(workspace, "regulatory.view")
  );
}

/**
 * The header button's count (public.reg_badge_count): items awaiting the business's decision for
 * people who assess, new verified items since their last visit for everyone else. Null when it
 * could not be read, so the badge is left off rather than showing a wrong 0.
 */
export async function regulatoryBadgeCount(workspace: Workspace): Promise<number | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reg_badge_count", {
    p_org: workspace.organisation.id,
  });
  if (error || typeof data !== "number") return null;
  return data;
}
