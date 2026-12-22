import { withPermissions, type DepartmentCover } from "@/core/department-cover";
import type { PermissionKey } from "@/core/permissions";
import type { Workspace } from "@/core/tenancy";

const TEAM_KEYS: PermissionKey[] = [
  "housekeeping.manage",
  "housekeeping.inspect",
  "housekeeping.lost_dispose",
];

export type HousekeepingAccess = {
  /** The workspace with the permissions that count at this property (or for this room). */
  ws: Workspace;
  /** Some of the person's housekeeping permissions do not count here. */
  limited: boolean;
  /** May clean a room nobody was given. */
  cleans: boolean;
  /** May read and change a lost-property owner's name and contact. */
  ownerDetails: boolean;
  /** May take a room off sale while reporting a fault. */
  offSale: boolean;
};

/**
 * What the Housekeeping screens offer this person at a property. Rooms are run by housekeeping
 * (a department of that kind), whole-property people and those with access to every department.
 * Reception also says who is in a room and takes a faulty room off sale. A room kept by another
 * department is planned, inspected and cleaned by that department. The database holds the same
 * rules (private.hk_can and the hk_* functions); this only decides which controls to show.
 */
export function housekeepingAccess(
  ws: Workspace,
  cover: DepartmentCover,
  locationId: string,
  roomDepartmentId: string | null = null,
): HousekeepingAccess {
  const team = cover.covers("housekeeping", locationId);
  const desk = team || cover.covers("reception", locationId);
  const own = roomDepartmentId !== null && ws.departmentIds.has(roomDepartmentId);
  const without: PermissionKey[] = team
    ? []
    : [
        ...TEAM_KEYS.filter((k) => !(own && k === "housekeeping.inspect")),
        ...(desk || own ? [] : (["housekeeping.occupancy"] as const)),
      ];
  return {
    ws: without.length ? withPermissions(ws, { without }) : ws,
    limited: without.some((k) => ws.permissions.has(k)),
    cleans: team || own,
    ownerDetails:
      ws.permissions.has("housekeeping.manage") && cover.worksIn("housekeeping", locationId),
    offSale: desk || own,
  };
}
