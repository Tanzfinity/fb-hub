import "server-only";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Database } from "@/lib/supabase/database.types";

export type BoardRow = Database["public"]["Functions"]["hk_board"]["Returns"][number];
export type HkSettings = {
  inspectionRequired: boolean;
  occupancyByView: boolean;
  checkInTime: string;
};

export const DEFAULT_SETTINGS: HkSettings = {
  inspectionRequired: true,
  occupancyByView: false,
  checkInTime: "15:00",
};

/** Every room in use at a property (RLS decides which), and the property's settings. */
export async function loadBoard(ws: Workspace, supabase: Supabase, locationId: string) {
  const [board, settings] = await Promise.all([
    fetchAll<BoardRow>((from, to) =>
      supabase
        .rpc("hk_board", { p_org: ws.organisation.id, p_location_id: locationId })
        .range(from, to),
    ),
    loadSettings(ws, supabase, locationId),
  ]);
  return {
    rooms: board.data ?? [],
    failed: Boolean(board.error || settings.failed),
    settings: settings.settings,
  };
}

/** The property's housekeeping settings (the defaults when none are saved). */
export async function loadSettings(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data, error } = await supabase.rpc("hk_settings_for", {
    p_org: ws.organisation.id,
    p_location_id: locationId,
  });
  const s = data?.[0];
  return {
    failed: Boolean(error),
    settings: s
      ? {
          inspectionRequired: s.inspection_required,
          occupancyByView: s.occupancy_by_view,
          checkInTime: s.check_in_time.slice(0, 5),
        }
      : DEFAULT_SETTINGS,
  };
}

/** Choices for the set-up forms at a property: room types, departments and checklists. */
export async function loadSetupOptions(ws: Workspace, supabase: Supabase, locationId: string) {
  const org = ws.organisation.id;
  const checklistsOn = ws.enabledModules.has("daily_operations");
  const [{ data: types }, { data: departments }, { data: templates }] = await Promise.all([
    supabase
      .from("hk_room_types")
      .select("id, name, clean_template_id, inspect_template_id, standard_minutes, archived_at")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .order("name"),
    supabase
      .from("departments")
      .select("id, name")
      .eq("organisation_id", org)
      .is("archived_at", null)
      .or(`location_id.is.null,location_id.eq.${locationId}`)
      .order("name"),
    checklistsOn
      ? supabase
          .from("checklist_templates")
          .select("id, name")
          .eq("organisation_id", org)
          .eq("frequency", "on_demand")
          .is("archived_at", null)
          .not("current_version_id", "is", null)
          .or(`location_id.is.null,location_id.eq.${locationId}`)
          .order("name")
      : Promise.resolve({ data: null }),
  ]);
  return {
    types: types ?? [],
    departments: departments ?? [],
    templates: checklistsOn ? (templates ?? []) : null,
  };
}
