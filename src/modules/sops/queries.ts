import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import type { Workspace } from "@/core/tenancy";

/** Categories, roles and locations used by the procedure editor. */
export async function getSopEditorOptions(ws: Workspace) {
  const supabase = await createClient();
  const [{ data: categories }, { data: roles }, { data: locations }] = await Promise.all([
    loaded(
      supabase
        .from("sop_categories")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("roles")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
    loaded(
      supabase
        .from("locations")
        .select("id, name")
        .eq("organisation_id", ws.organisation.id)
        .is("archived_at", null)
        .order("name"),
    ),
  ]);
  return { categories: categories ?? [], roles: roles ?? [], locations: locations ?? [] };
}
