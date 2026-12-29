/**
 * Who may open a department's workspace page, worked out from the fields workspace_context()
 * already returns. Mirrors private.person_can_access_department() (the rule RLS uses for
 * department-tagged rows): the access-all permissions, an assignment to the department, or an
 * assignment with no department at the department's property ("works across the property").
 * Pure, so it is tested without a database. Presentation only: every card on the page reads
 * its rows under the person's own RLS, which decides again.
 */

export type DepartmentAccessSubject = {
  permissions: ReadonlySet<string>;
  departmentIds: ReadonlySet<string>;
  wholePropertyLocationIds: ReadonlySet<string>;
  managedDepartmentIds: ReadonlySet<string>;
};

export type DepartmentRef = {
  id: string;
  /** null: a department for the whole business (every property). */
  location_id: string | null;
  archived_at?: string | null;
};

export function canOpenDepartment(who: DepartmentAccessSubject, dept: DepartmentRef): boolean {
  if (dept.archived_at) return false;
  if (who.permissions.has("locations.access_all") || who.permissions.has("departments.access_all"))
    return true;
  if (who.departmentIds.has(dept.id)) return true;
  // An assignment with no department: every department at that property (or, for a
  // business-wide department, at any property, as `loc is null` in the SQL rule).
  if (dept.location_id === null) return who.wholePropertyLocationIds.size > 0;
  return who.wholePropertyLocationIds.has(dept.location_id);
}

export type PlaceOfWork = {
  location_id: string;
  department_id: string | null;
  added_from_elsewhere: boolean;
};

/**
 * Whether someone's staff records are this person's to see: they share a department, or the person
 * covers the property they work at. Mirrors private.rls_manageable_members() (own records apart), so
 * a screen can leave people out instead of showing their hidden records as "none". A place added by
 * another property's manager gives no reach while the person has a place of their own.
 */
export function reachesPerson(
  who: DepartmentAccessSubject,
  myLocationIds: Iterable<string>,
  theirs: readonly PlaceOfWork[],
): boolean {
  if (who.permissions.has("locations.access_all")) return true;
  const own = theirs.filter((a) => !a.added_from_elsewhere);
  return sharesPlace(who, myLocationIds, own.length > 0 ? own : theirs);
}

/**
 * Whether the person is in the caller's HR and pay reach (given the permission): they work at one of
 * the caller's properties, whatever the department. Mirrors private.rls_hr_people(). A place added by
 * another property's manager does not count while the person has a place of their own.
 */
export function hrCovers(
  who: DepartmentAccessSubject,
  myLocationIds: Iterable<string>,
  theirs: readonly PlaceOfWork[],
): boolean {
  if (who.permissions.has("locations.access_all")) return true;
  const mine = new Set(myLocationIds);
  const own = theirs.filter((a) => !a.added_from_elsewhere);
  return (own.length > 0 ? own : theirs).some((a) => mine.has(a.location_id));
}

/** Whether the person works somewhere the caller runs, whoever added them (name and work there only). */
export function sharesPlace(
  who: DepartmentAccessSubject,
  myLocationIds: Iterable<string>,
  theirs: readonly PlaceOfWork[],
): boolean {
  const mine = new Set(myLocationIds);
  const allDepartments = who.permissions.has("departments.access_all");
  return theirs.some(
    (a) =>
      who.wholePropertyLocationIds.has(a.location_id) ||
      (allDepartments && mine.has(a.location_id)) ||
      (a.department_id !== null && who.departmentIds.has(a.department_id)),
  );
}

/**
 * Where the person may invite somebody (the invitation policies hold the same rule): anywhere with
 * access to all properties, otherwise their whole properties and their own departments.
 */
export function invitablePlaces<
  L extends { id: string },
  D extends { id: string; location_id: string | null },
>(
  who: DepartmentAccessSubject,
  myLocationIds: Iterable<string>,
  locations: readonly L[],
  departments: readonly D[],
): { anywhere: boolean; locations: L[]; departments: D[] } {
  if (who.permissions.has("locations.access_all"))
    return { anywhere: true, locations: [...locations], departments: [...departments] };
  const whole = new Set(who.wholePropertyLocationIds);
  if (who.permissions.has("departments.access_all")) for (const id of myLocationIds) whole.add(id);
  const mine = departments.filter(
    (d) => d.location_id !== null && (whole.has(d.location_id) || who.departmentIds.has(d.id)),
  );
  const reach = new Set([...whole, ...mine.map((d) => d.location_id)]);
  return {
    anywhere: false,
    locations: locations.filter((l) => reach.has(l.id)),
    departments: mine,
  };
}

/** Manage controls show only for departments the person runs (managed_department_ids). */
export function canManageDepartmentPage(who: DepartmentAccessSubject, deptId: string): boolean {
  return who.managedDepartmentIds.has(deptId);
}

/** Whether the person has any department page to open (the menu's Departments entry). */
export function hasDepartmentPages(who: DepartmentAccessSubject): boolean {
  return (
    who.permissions.has("locations.access_all") ||
    who.permissions.has("departments.access_all") ||
    who.departmentIds.size > 0 ||
    who.managedDepartmentIds.size > 0 ||
    who.wholePropertyLocationIds.size > 0
  );
}
