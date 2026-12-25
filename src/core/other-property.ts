import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getLogger } from "@/lib/log";
import { getCurrentProperty, type Property } from "./properties";
import { nowMs } from "./time";
import type { Workspace } from "./tenancy";

/** What an empty page would have listed. */
export type PropertyRecords =
  "rooms" | "treatments" | "events" | "eventRooms" | "enquiries" | "stock" | "assets" | "equipment";

/** Enough rows to name the properties: the page needs their names, not a total. */
const ENOUGH = 200;

/**
 * The other properties the person may open that have what this page is missing, so an empty page
 * can say where it is. Call it only when the page is empty: it is one small read, made under the
 * person's own rights. Empty when there is nowhere else, or when it could not be read.
 */
export async function propertiesWith(
  ws: Workspace,
  what: PropertyRecords,
): Promise<{ current: Property; others: Property[] } | null> {
  const { current, properties } = await getCurrentProperty(ws);
  const elsewhere = properties.filter((p) => p.id !== current?.id);
  if (!current || elsewhere.length === 0) return null;
  const supabase = await createClient();
  const org = ws.organisation.id;
  const ids = elsewhere.map((p) => p.id);
  const inUse = (
    table: "hk_rooms" | "spa_treatments" | "ev_spaces" | "st_items" | "mt_assets" | "fs_equipment",
  ) =>
    supabase
      .from(table)
      .select("location_id")
      .eq("organisation_id", org)
      .in("location_id", ids)
      .is("archived_at", null)
      .limit(ENOUGH);
  const read = {
    rooms: () => inUse("hk_rooms"),
    treatments: () => inUse("spa_treatments"),
    eventRooms: () => inUse("ev_spaces"),
    stock: () => inUse("st_items"),
    assets: () => inUse("mt_assets"),
    equipment: () => inUse("fs_equipment"),
    events: () =>
      supabase
        .from("ev_events")
        .select("location_id")
        .eq("organisation_id", org)
        .in("location_id", ids)
        .in("status", ["provisional", "confirmed"])
        .gte("ends_at", new Date(nowMs()).toISOString())
        .limit(ENOUGH),
    enquiries: () =>
      supabase
        .from("ev_enquiries")
        .select("location_id")
        .eq("organisation_id", org)
        .in("location_id", ids)
        .eq("status", "new")
        .limit(ENOUGH),
  };
  const { data, error } = await read[what]();
  if (error) {
    getLogger().error("other_property.load_failed", { code: error.code });
    return null;
  }
  const found = new Set((data ?? []).map((r) => r.location_id));
  const others = elsewhere.filter((p) => found.has(p.id));
  return others.length ? { current, others } : null;
}
