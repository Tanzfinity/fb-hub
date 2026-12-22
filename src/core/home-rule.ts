/**
 * Which home page a person lands on, and which department it opens on. Pure (tested without a
 * database); `home.ts` adds the reads. Decided from the workspace level, permission keys and
 * assignments, never from a role's or department's name. Presentation only: every read on the
 * page runs under the person's own RLS, which decides again.
 */
import type { WorkspaceLevel } from "./workspace-level";

export type HomeSubject = {
  workspaceLevel: WorkspaceLevel;
  permissions: ReadonlySet<string>;
  departmentIds: ReadonlySet<string>;
  managedDepartmentIds: ReadonlySet<string>;
  wholePropertyLocationIds: ReadonlySet<string>;
};

export type HomeKind = "overview" | "staff" | "department";

/** The departments someone both runs and works in: the only ones their home can open on. */
export function homeDepartmentIds(who: HomeSubject): string[] {
  return [...who.managedDepartmentIds].filter((id) => who.departmentIds.has(id)).sort();
}

/**
 * The home department when there is only one to choose, known without any read (the workspace
 * already names it), so its first panel can be read beside `loadHomeDepartments`. Null when the
 * home is not a department or the main one has to be looked up.
 */
export function onlyHomeDepartmentId(who: HomeSubject): string | null {
  const ids = homeFor(who) === "department" ? homeDepartmentIds(who) : [];
  return ids.length === 1 ? ids[0] : null;
}

/** Department level, and limited to departments: nobody covering a whole property or business. */
function limitedToDepartments(who: HomeSubject): boolean {
  return (
    who.workspaceLevel === "department" &&
    !who.permissions.has("locations.access_all") &&
    !who.permissions.has("departments.access_all") &&
    who.wholePropertyLocationIds.size === 0
  );
}

/**
 * - staff level: the staff home;
 * - management level, or department level covering a whole property or every department: the
 *   Overview;
 * - otherwise their department's dashboard, or the staff home when there is no department to
 *   open. Never the property-wide Overview.
 */
export function homeFor(who: HomeSubject): HomeKind {
  if (who.workspaceLevel === "staff") return "staff";
  if (!limitedToDepartments(who)) return "overview";
  return homeDepartmentIds(who).length > 0 ? "department" : "staff";
}

/**
 * Whether the menu, search and area pages are narrowed to the person's departments: everyone the
 * rule above keeps off the Overview, except staff, whose menu does not change.
 */
export function hasDepartmentMenu(who: HomeSubject): boolean {
  return limitedToDepartments(who);
}

export type HomeDepartmentRow = { id: string; name: string };

export type HomeAssignment = {
  department_id: string | null;
  location_id: string;
  is_main_department: boolean;
  is_primary: boolean;
};

const byNameThenId = (a: HomeDepartmentRow, b: HomeDepartmentRow) =>
  a.name.localeCompare(b.name, "en-GB") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The switcher's order: by name, then id. */
export function sortHomeDepartments<T extends HomeDepartmentRow>(departments: readonly T[]): T[] {
  return [...departments].sort(byNameThenId);
}

/**
 * The department the home opens on: the main one at the property the person last chose, then at
 * their home property (`is_primary`), then any main one, then the first by name and id. Null
 * when there are none. The property is the assignment's own, so a business-wide department
 * (no property) counts where the person works in it.
 */
export function mainDepartmentId(
  departments: readonly HomeDepartmentRow[],
  assignments: readonly HomeAssignment[],
  savedLocationId: string | null,
): string | null {
  const sorted = sortHomeDepartments(departments);
  const homeLocationId = assignments.find((a) => a.is_primary)?.location_id ?? null;
  const mainAt = (locationId: string | null) =>
    locationId === null
      ? undefined
      : sorted.find((d) =>
          assignments.some(
            (a) => a.is_main_department && a.department_id === d.id && a.location_id === locationId,
          ),
        );
  const anyMain = () =>
    sorted.find((d) => assignments.some((a) => a.is_main_department && a.department_id === d.id));
  return (mainAt(savedLocationId) ?? mainAt(homeLocationId) ?? anyMain() ?? sorted[0])?.id ?? null;
}

/**
 * The department to show for `?dept=`: one of the person's own, else their main one. An unknown
 * or someone else's id behaves exactly like none, so it reveals nothing.
 */
export function pickHomeDepartment<T extends HomeDepartmentRow>(
  departments: readonly T[],
  mainId: string | null,
  requested: unknown,
): T | null {
  return (
    departments.find((d) => d.id === requested) ??
    departments.find((d) => d.id === mainId) ??
    departments[0] ??
    null
  );
}
