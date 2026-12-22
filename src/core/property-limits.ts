import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getLogger } from "@/lib/log";
import { limitsFrom, type PropertyLimits } from "./department-limits";
import type { PermissionKey } from "./permissions";
import { can, type Workspace } from "./tenancy";

/** Permissions whose screens ask whose work is whose; without any there is nothing to look up. */
const KEYS: PermissionKey[] = [
  "stock.manage",
  "maintenance.manage",
  "fnb.refusals_view",
  "regulatory.licences",
  "regulatory.view",
  "reports.view",
  "takings.manage",
  "checklists.manage",
  "events.manage",
  "housekeeping.manage",
  "spa.manage",
  "rota.manage",
];

/**
 * Whose work is whose at each property, as the database rules see it
 * (public.my_property_limits). Presentation only: the database checks every read and write again.
 * No call for people with access to all properties; at most one per request for everyone else.
 */
export const propertyLimits = cache(async (ws: Workspace): Promise<PropertyLimits> => {
  if (can(ws, "locations.access_all")) return limitsFrom({ everything: true });
  if (!KEYS.some((k) => can(ws, k))) return limitsFrom({ rows: [] });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_property_limits", { p_org: ws.organisation.id });
  if (error) getLogger().error("property_limits.load_failed", { code: error.code });
  return limitsFrom(error || !data ? { failed: true } : { rows: data });
});
