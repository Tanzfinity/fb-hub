import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getLogger } from "@/lib/log";
import { can, type Workspace } from "./tenancy";
import { coverFrom, type DepartmentCover, type DepartmentKind } from "./department-cover";

const KINDS: DepartmentKind[] = ["events", "housekeeping", "reception"];

/**
 * Which properties this person covers for each kind of department, as the database rules see it
 * (`private.rls_department_kind_locations`). Presentation only: the database checks every read
 * and write again. No call for people with access to all departments or whole properties; at most
 * one call per request for everyone else.
 */
export const departmentCover = cache(async (ws: Workspace): Promise<DepartmentCover> => {
  if (can(ws, "locations.access_all") || can(ws, "departments.access_all"))
    return coverFrom({ everything: true });
  if ([...ws.assignedLocationIds].every((id) => ws.wholePropertyLocationIds.has(id)))
    return coverFrom({ whole: ws.wholePropertyLocationIds });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_department_kind_locations", {
    p_org: ws.organisation.id,
    p_kinds: KINDS,
  });
  if (error) getLogger().error("department_cover.load_failed", { code: error.code });
  return coverFrom(error || !data ? { failed: true } : { rows: data });
});
