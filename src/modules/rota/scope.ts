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
