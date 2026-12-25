import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getLogger } from "@/lib/log";
import { can, type Workspace } from "./tenancy";

/**
 * The properties whose spa this person may open, as the database rule sees it
 * (`private.rls_spa_locations`); null when that could not be read. Once per request.
 */
export const spaLocations = cache(async (ws: Workspace): Promise<string[] | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("spa_my_locations", { p_org: ws.organisation.id });
  if (error) getLogger().error("spa_access.load_failed", { code: error.code });
  return error ? null : (data ?? []);
});

/**
 * Whether the menus may offer the spa: false only when every spa page would say "You can't open
 * the spa". Presentation only; the pages and the database check again. The database is asked only
 * about people who work in departments alone: the others always have a spa they can open.
 */
export async function spaInMenus(ws: Workspace): Promise<boolean> {
  if (!ws.enabledModules.has("spa")) return false;
  if (can(ws, "locations.access_all") || can(ws, "departments.access_all")) return true;
  if (ws.wholePropertyLocationIds.size > 0) return true;
  const open = await spaLocations(ws);
  return open === null || open.length > 0;
}

/** The modules the menus are built from: the business's, without a spa closed to this person. */
export const menuModules = cache(async (ws: Workspace): Promise<ReadonlySet<string>> => {
  if (!ws.enabledModules.has("spa") || (await spaInMenus(ws))) return ws.enabledModules;
  return new Set([...ws.enabledModules].filter((m) => m !== "spa"));
});
