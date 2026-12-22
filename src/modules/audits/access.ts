import { workspaceCovers } from "@/core/department-limits";
import type { Workspace } from "@/core/tenancy";

/**
 * Whether audits.manage lets the person act on an audit or template at a property (null: a template
 * for every property): they cover the whole property, or they started that audit or made that
 * template. Known from the workspace, so no database call. Presentation only:
 * private.au_can_change() decides.
 */
export function canChangeAudit(
  ws: Pick<
    Workspace,
    "permissions" | "assignedLocationIds" | "departmentKinds" | "wholePropertyLocationIds"
  > & { user: { id: string } },
  locationId: string | null,
  ownerId: string | null,
): boolean {
  if (!ws.permissions.has("audits.manage")) return false;
  if (locationId === null) return ws.permissions.has("locations.access_all");
  return ownerId === ws.user.id || workspaceCovers(ws, "whole_property", locationId) === true;
}
