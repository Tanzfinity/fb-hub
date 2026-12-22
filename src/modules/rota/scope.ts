import type { Workspace } from "@/core/tenancy";

/**
 * Does this person work across the whole property (every department)? Only they may see its
 * labour budget, sales forecast and full published versions. Mirrors
 * private.rota_property_locations(), which the database enforces (it also needs rota.manage).
 */
export function coversWholeProperty(
  ws: Pick<Workspace, "permissions" | "wholePropertyLocationIds">,
  locationId: string,
): boolean {
  return (
    ws.permissions.has("locations.access_all") ||
    ws.permissions.has("departments.access_all") ||
    ws.wholePropertyLocationIds.has(locationId)
  );
}

/**
 * Which departments a rota manager plans at a property. Someone who sees every
 * department (locations.access_all / departments.access_all) or has a
 * whole-property assignment plans them all; otherwise only the departments they
 * are assigned to. Mirrors private.can_manage_department(), which the database
 * enforces.
 */
export type PlanningScope = { all: boolean; departmentIds: string[] };

export function planningScope(
  seesEveryDepartment: boolean,
  myAssignments: { department_id: string | null }[],
): PlanningScope {
  const all = seesEveryDepartment || myAssignments.some((a) => a.department_id === null);
  return {
    all,
    departmentIds: all
      ? []
      : [...new Set(myAssignments.map((a) => a.department_id).filter((d): d is string => !!d))],
  };
}

/** Can this scope plan a shift or staffing level in this department (null = property-wide)? */
export function plansDepartment(scope: PlanningScope, departmentId: string | null): boolean {
  return scope.all || (departmentId !== null && scope.departmentIds.includes(departmentId));
}
