import type { Supabase } from "@/core/server-action";

/**
 * Who is asking, as the AI Core sees it: their workspace level and departments.
 *
 * Workspace levels (permissions and assignments only, never role names):
 *   - management:  holds reports.view AND a management-grade manage permission
 *                  (MANAGEMENT_PERMISSIONS) AND is not limited to departments: they have
 *                  locations.access_all, or an assignment with no department (which
 *                  private.can_access_department() reads as "every department at that property").
 *   - department:  not management, holds reports.view AND any manage or lead permission
 *                  (MANAGEMENT_PERMISSIONS or LEAD_PERMISSIONS), and is assigned to at least one
 *                  department or to none (unscoped). They manage the departments they are
 *                  assigned to (managedDepartmentIds).
 *   - staff:       everyone else.
 *
 * What this guarantees: no single permission granted by mistake raises a team member to
 * management, because management needs reports.view and a management-grade manage permission
 * together, and a team member holds neither. Supervisor-grade keys (LEAD_PERMISSIONS) never
 * reach management, whatever the assignment. One slipped key also never reaches department
 * level, which needs reports.view plus a manage or lead key. Two or more slipped keys can, so the
 * level is a second layer on top of each tool's permission check, the property boundary and
 * RLS, not a replacement for correct roles.
 *
 * Known limit (review M1): allDepartments is not tied to a property. An assignment with no
 * department at one property counts as "every department" (and, with the keys above, as
 * management) at every property the person is assigned to, while the database rule
 * (private.can_access_department) checks per property. The AI filter is therefore looser than
 * RLS here, never tighter: RLS still decides which rows each query returns, and
 * assignedLocationIds still bounds the properties.
 *
 * The workspace type is being extended with the same fields by another change (workspace
 * foundation). Until it is, `resolveDepartmentScope` derives them from the person's own
 * employee_assignments rows under RLS; once the workspace carries them, they are used as they
 * are. Either way the property boundary (assignedLocationIds) and RLS still apply.
 */

export const WORKSPACE_LEVELS = ["staff", "department", "management"] as const;
export type WorkspaceLevel = (typeof WORKSPACE_LEVELS)[number];

/** staff < department < management. */
export function levelRank(level: WorkspaceLevel): number {
  return WORKSPACE_LEVELS.indexOf(level);
}

export function atLeast(level: WorkspaceLevel, min: WorkspaceLevel): boolean {
  return levelRank(level) >= levelRank(min);
}

/** Manage permissions held by people who run a property or a department (not by supervisors). */
export const MANAGEMENT_PERMISSIONS: readonly string[] = [
  "org.manage",
  "people.manage",
  "staff.manage",
  "rota.manage",
  "checklists.manage",
  "food_safety.manage",
  "maintenance.manage",
  "housekeeping.manage",
];

/**
 * Lead (supervisor-grade) permissions: the supervisor template holds these. With reports.view
 * they give department level at most, never management.
 */
export const LEAD_PERMISSIONS: readonly string[] = [
  "tasks.manage",
  "incidents.manage",
  "actions.manage",
  "actions.resolve",
  "briefings.publish",
  "handovers.acknowledge",
];

/** Required for any level above staff. */
export const REPORTS_PERMISSION = "reports.view";

const ALL_DEPARTMENT_PERMISSIONS = ["departments.access_all", "locations.access_all"];

export type DepartmentScope = {
  workspaceLevel: WorkspaceLevel;
  /** True when the person may see every department at their properties. */
  allDepartments: boolean;
  /** Departments the person is assigned to. */
  departmentIds: ReadonlySet<string>;
  /** Departments the person manages (empty for staff). */
  managedDepartmentIds: ReadonlySet<string>;
};

export type AssignmentRow = { department_id: string | null };

/** The rule above, from permissions and the person's own assignments. Pure. */
export function deriveDepartmentScope(
  permissions: ReadonlySet<string>,
  assignments: readonly AssignmentRow[],
): DepartmentScope {
  const departmentIds = new Set(
    assignments.map((a) => a.department_id).filter((d): d is string => Boolean(d)),
  );
  const unscopedAssignment = assignments.some((a) => a.department_id === null);
  const allDepartments =
    ALL_DEPARTMENT_PERMISSIONS.some((p) => permissions.has(p)) || unscopedAssignment;
  // Not limited to departments: departments.access_all alone does not count (decision I1).
  const unscoped = permissions.has("locations.access_all") || unscopedAssignment;
  const reports = permissions.has(REPORTS_PERMISSION);
  const manages = MANAGEMENT_PERMISSIONS.some((p) => permissions.has(p));
  const leads = manages || LEAD_PERMISSIONS.some((p) => permissions.has(p));
  const workspaceLevel: WorkspaceLevel =
    reports && manages && unscoped
      ? "management"
      : reports && leads && (departmentIds.size > 0 || unscoped)
        ? "department"
        : "staff";
  return {
    workspaceLevel,
    allDepartments,
    departmentIds,
    managedDepartmentIds: workspaceLevel === "staff" ? new Set() : new Set(departmentIds),
  };
}

/** The workspace fields this adapter reads (the department ones are optional until added). */
export type WorkspaceLike = {
  organisation: { id: string };
  membershipId: string;
  permissions: ReadonlySet<string>;
  workspaceLevel?: unknown;
  departmentIds?: unknown;
  managedDepartmentIds?: unknown;
  allDepartments?: unknown;
};

function idSet(v: unknown): Set<string> | null {
  if (v instanceof Set) return new Set([...v].filter((x): x is string => typeof x === "string"));
  if (Array.isArray(v)) return new Set(v.filter((x): x is string => typeof x === "string"));
  return null;
}

function isLevel(v: unknown): v is WorkspaceLevel {
  return typeof v === "string" && (WORKSPACE_LEVELS as readonly string[]).includes(v);
}

export type ResolvedDepartmentScope = DepartmentScope & { departmentNames: string[] };

/**
 * The department scope for the AI Core. Uses the workspace's own fields when present (level capped
 * at the one the permissions and assignments give);
 * otherwise reads the person's assignments (one query, the person's session, RLS). Department
 * names (for the prompt) are read in the same round trip.
 */
export async function resolveDepartmentScope(
  ws: WorkspaceLike,
  db: Supabase,
): Promise<ResolvedDepartmentScope> {
  const org = ws.organisation.id;
  const wsDepartments = idSet(ws.departmentIds);
  const fromWorkspace = isLevel(ws.workspaceLevel) && wsDepartments !== null;

  const [assignments, departments] = await Promise.all([
    // Always read: the level is capped at what the permissions and assignments give (below).
    db
      .from("employee_assignments")
      .select("department_id")
      .eq("organisation_id", org)
      .eq("membership_id", ws.membershipId),
    db.from("departments").select("id, name").eq("organisation_id", org).order("name"),
  ]);
  if (assignments.error) throw new Error("Could not read the person's assignments");

  const derived = deriveDepartmentScope(
    ws.permissions,
    (assignments.data ?? []) as AssignmentRow[],
  );
  let scope: DepartmentScope;
  if (fromWorkspace) {
    // workspace_context() gives a looser level (access_all + any lead key is 'management'), meant
    // for page layout. The AI takes the lower of the two, so a slipped permission cannot lift it.
    const wsLevel = ws.workspaceLevel as WorkspaceLevel;
    const level = atLeast(derived.workspaceLevel, wsLevel) ? wsLevel : derived.workspaceLevel;
    const managed = idSet(ws.managedDepartmentIds) ?? new Set<string>();
    scope = {
      workspaceLevel: level,
      // Without an explicit flag, only the permissions open every department (fails closed).
      allDepartments:
        typeof ws.allDepartments === "boolean"
          ? ws.allDepartments
          : ALL_DEPARTMENT_PERMISSIONS.some((p) => ws.permissions.has(p)),
      departmentIds: wsDepartments,
      managedDepartmentIds: level === "staff" ? new Set() : managed,
    };
  } else {
    scope = derived;
  }
  const names = new Map(
    ((departments.data ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]),
  );
  const departmentNames = [...scope.departmentIds]
    .map((id) => names.get(id))
    .filter((n): n is string => Boolean(n))
    .sort((a, b) => a.localeCompare(b, "en-GB"));
  return { ...scope, departmentNames };
}
