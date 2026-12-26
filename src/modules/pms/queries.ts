import "server-only";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";

/** A connection as the settings page shows it. There is no password column to read. */
export type PmsConnection = Pick<
  Tables<"pms_connections">,
  | "id"
  | "location_id"
  | "mode"
  | "site_id"
  | "interface_id"
  | "operator_code"
  | "endpoint_key"
  | "rooms_to_sell"
  | "enabled"
  | "last_synced_at"
  | "last_status"
  | "last_error_code"
>;

export type PmsDailyFigures = Pick<
  Tables<"pms_daily_figures">,
  | "location_id"
  | "day"
  | "arrivals_rooms"
  | "arrivals_guests"
  | "departures_rooms"
  | "departures_guests"
  | "departures_left_rooms"
  | "inhouse_rooms"
  | "inhouse_guests"
  | "occupancy_pct"
  | "source"
  | "synced_at"
>;

/**
 * The business's hotel system connections that this person may manage (RLS: pms.manage,
 * the module on and the property reachable). Throws when the read fails, so a failure is
 * never shown as "not set up".
 */
export async function getConnections(orgId: string): Promise<PmsConnection[]> {
  const supabase = await createClient();
  const { data, error } = await fetchAll<PmsConnection>((from, to) =>
    supabase
      .from("pms_connections")
      .select(
        "id, location_id, mode, site_id, interface_id, operator_code, endpoint_key, rooms_to_sell, enabled, last_synced_at, last_status, last_error_code",
      )
      .eq("organisation_id", orgId)
      .order("location_id")
      .range(from, to),
  );
  if (error || !data) throw new Error(`Could not load hotel system connections (${error?.code})`);
  return data;
}

/**
 * Daily figures for some properties between two London dates (YYYY-MM-DD, both included).
 * RLS limits the rows to pms.view or pms.manage holders. Throws when the read fails.
 */
export async function getFigures(
  orgId: string,
  locationIds: string[],
  from: string,
  to: string,
): Promise<PmsDailyFigures[]> {
  if (locationIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await fetchAll<PmsDailyFigures>((a, b) =>
    supabase
      .from("pms_daily_figures")
      .select(
        "location_id, day, arrivals_rooms, arrivals_guests, departures_rooms, departures_guests, departures_left_rooms, inhouse_rooms, inhouse_guests, occupancy_pct, source, synced_at",
      )
      .eq("organisation_id", orgId)
      .in("location_id", locationIds)
      .gte("day", from)
      .lte("day", to)
      .order("location_id")
      .order("day")
      .range(a, b),
  );
  if (error || !data) throw new Error(`Could not load hotel figures (${error?.code})`);
  return data;
}

export type RoomsDate = { from_day: string; rooms: number | null };

/** The saved numbers of rooms to sell and the day each starts, the first one first. */
export async function getRoomsDates(locationId: string): Promise<RoomsDate[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pms_rooms_dates", { p_location: locationId });
  // PGRST202: the database has no start dates yet; the number of today shows as before.
  if (error?.code === "PGRST202") return [];
  if (error || !data) throw new Error(`Could not load the rooms to sell (${error?.code})`);
  return data;
}
