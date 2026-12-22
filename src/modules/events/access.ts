import { withPermissions, type DepartmentCover } from "@/core/department-cover";
import type { Workspace } from "@/core/tenancy";

/**
 * What the Events screens offer this person at a property (null: anywhere, for business-wide
 * fields and templates). Bookings and function sheets are run by the events team (a department of
 * kind "events"), whole-property people and those with access to every department; everyone else
 * with an events permission reads confirmed events and issued sheets. The database holds the same
 * rule (private.ev_can and the ev_* policies); this only decides which controls to show.
 */
export function eventsWorkspace(
  ws: Workspace,
  cover: DepartmentCover,
  locationId: string | null,
): { ws: Workspace; limited: boolean } {
  const runs = ws.permissions.has("events.manage") || ws.permissions.has("events.sheets");
  if (!runs || cover.covers("events", locationId)) return { ws, limited: false };
  return {
    ws: withPermissions(ws, { without: ["events.manage", "events.sheets"], plus: ["events.view"] }),
    limited: true,
  };
}
