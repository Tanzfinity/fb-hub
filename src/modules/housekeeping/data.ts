import "server-only";
import type { Supabase } from "@/core/server-action";
import type { Workspace } from "@/core/tenancy";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Database } from "@/lib/supabase/database.types";
import { londonLocalToIso } from "@/core/time";
import type { LostFilters } from "./lost";
import { loaded } from "@/lib/supabase/loaded";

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

/** How many days the property keeps lost property (90 when no settings are saved). */
export async function loadLostKeepDays(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data } = await loaded(
    supabase
      .from("hk_settings")
      .select("lost_keep_days")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId)
      .maybeSingle(),
  );
  return data?.lost_keep_days ?? DEFAULT_LOST_KEEP_DAYS;
}

export const DEFAULT_LOST_KEEP_DAYS = 90;

/** Choices for the set-up forms at a property: room types, departments and checklists. */
export async function loadSetupOptions(ws: Workspace, supabase: Supabase, locationId: string) {
  const org = ws.organisation.id;
  const checklistsOn = ws.enabledModules.has("daily_operations");
  const [{ data: types }, { data: departments }, { data: templates }] = await Promise.all([
    loaded(
      supabase
        .from("hk_room_types")
        .select("id, name, clean_template_id, inspect_template_id, standard_minutes, archived_at")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .order("name"),
    ),
    loaded(
      supabase
        .from("departments")
        .select("id, name")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .or(`location_id.is.null,location_id.eq.${locationId}`)
        .order("name"),
    ),
    loaded(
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
    ),
  ]);
  return {
    types: types ?? [],
    departments: departments ?? [],
    templates: checklistsOn ? (templates ?? []) : null,
  };
}

export type LostItem = Database["public"]["Tables"]["hk_lost_items"]["Row"];

const LOST_LIST_LIMIT = 200;
const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The day after a YYYY-MM-DD date, as YYYY-MM-DD. */
function nextDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Lost property at a property, newest first, with the filters applied (dates are London days).
 * At most 200 items: the filters narrow anything longer.
 */
export async function loadLostItems(
  ws: Workspace,
  supabase: Supabase,
  locationId: string,
  filters: LostFilters,
) {
  let query = supabase
    .from("hk_lost_items")
    .select("*")
    .eq("organisation_id", ws.organisation.id)
    .eq("location_id", locationId);
  if (filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.roomId) query = query.eq("room_id", filters.roomId);
  if (filters.from) query = query.gte("found_at", londonLocalToIso(`${filters.from}T00:00`)!);
  if (filters.to) query = query.lt("found_at", londonLocalToIso(`${nextDay(filters.to)}T00:00`)!);
  if (filters.q) query = query.ilike("description", likeTerm(filters.q));
  const { data, error } = await query
    .order("found_at", { ascending: false })
    .order("id")
    .limit(LOST_LIST_LIMIT + 1);
  const rows = data ?? [];
  return {
    items: rows.slice(0, LOST_LIST_LIMIT),
    more: rows.length > LOST_LIST_LIMIT,
    failed: Boolean(error),
  };
}

/** Rooms at a property for the lost property pickers (RLS decides which). */
export async function loadRoomChoices(ws: Workspace, supabase: Supabase, locationId: string) {
  const { data } = await loaded(
    fetchAll<{ id: string; number: string; archived_at: string | null }>((from, to) =>
      supabase
        .from("hk_rooms")
        .select("id, number, archived_at")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", locationId)
        .order("number")
        .order("id")
        .range(from, to),
    ),
  );
  return data ?? [];
}
