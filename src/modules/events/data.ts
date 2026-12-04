import "server-only";
import type { Supabase } from "@/core/server-action";
import type { EventStatus, EventType, Layout } from "./constants";

export const EVENT_COLUMNS =
  "id, location_id, space_id, title, event_type, status, starts_at, ends_at, guests, final_guests, final_numbers_due, layout, team_notes, coordinator_id, sheet_version, sheet_issued_at, sheet_changed_at, confirmed_at, completed_at, cancelled_at, cancelled_reason, created_at";

export type EventRow = {
  id: string;
  location_id: string;
  space_id: string | null;
  title: string;
  event_type: EventType;
  status: EventStatus;
  starts_at: string;
  ends_at: string;
  guests: number;
  final_guests: number | null;
  final_numbers_due: string | null;
  layout: Layout | null;
  team_notes: string | null;
  coordinator_id: string | null;
  sheet_version: number;
  sheet_issued_at: string | null;
  sheet_changed_at: string | null;
  confirmed_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  created_at: string;
};

export type Space = {
  id: string;
  location_id: string;
  name: string;
  capacity_seated: number | null;
  capacity_standing: number | null;
  notes: string | null;
  archived_at: string | null;
};

/** Rooms in an organisation (optionally one property), active first then by name. */
export async function loadSpaces(
  supabase: Supabase,
  organisationId: string,
  locationId: string | null,
): Promise<{ spaces: Space[]; failed: boolean }> {
  let q = supabase
    .from("ev_spaces")
    .select("id, location_id, name, capacity_seated, capacity_standing, notes, archived_at")
    .eq("organisation_id", organisationId)
    .order("name")
    .order("id");
  if (locationId) q = q.eq("location_id", locationId);
  const { data, error } = await q;
  return { spaces: (data ?? []) as Space[], failed: Boolean(error) };
}
