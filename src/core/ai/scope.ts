import type { Supabase } from "@/core/server-action";

/**
 * Who is asking, as the AI Core sees it: their workspace level and departments.
 *
 * Workspace levels (permissions and assignments only, never role names):
 *   - management:  sees every department at their properties (departments.access_all, or
 *                  locations.access_all, or an assignment with no department, which
 *                  private.can_access_department() reads as "every department here") AND holds
 *                  a report or manage permission (MANAGEMENT_PERMISSIONS).
 *   - department:  not management, holds a report or manage permission, and is assigned to at
 *                  least one department: they manage those departments (managedDepartmentIds).
 *   - staff:       everyone else.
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

/** Permissions that mean someone runs a team or a department (manage rights). */
export const MANAGE_PERMISSIONS: readonly string[] = [
  "org.manage",
  "people.manage",
  "staff.manage",
  "rota.manage",
  "tasks.manage",
  "checklists.manage",
  "incidents.manage",
  "actions.resolve",
  "actions.manage",
  "food_safety.manage",
  "maintenance.manage",
  "housekeeping.manage",
  "briefings.publish",
  "handovers.acknowledge",
];

/** Report or manage permissions: with access to every department, they make management. */
export const MANAGEMENT_PERMISSIONS: readonly string[] = ["reports.view", ...MANAGE_PERMISSIONS];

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
  const allDepartments =
    ALL_DEPARTMENT_PERMISSIONS.some((p) => permissions.has(p)) ||
    assignments.some((a) => a.department_id === null);
  const reportsOrManages = MANAGEMENT_PERMISSIONS.some((p) => permissions.has(p));
  const workspaceLevel: WorkspaceLevel =
    allDepartments && reportsOrManages
      ? "management"
      : reportsOrManages && departmentIds.size > 0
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
 * The department scope for the AI Core. Uses the workspace's own fields when present;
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
    fromWorkspace
      ? Promise.resolve({ data: [] as AssignmentRow[], error: null })
      : db
          .from("employee_assignments")
          .select("department_id")
          .eq("organisation_id", org)
          .eq("membership_id", ws.membershipId),
    db.from("departments").select("id, name").eq("organisation_id", org).order("name"),
  ]);
  if (assignments.error) throw new Error("Could not read the person's assignments");

  let scope: DepartmentScope;
  if (fromWorkspace) {
    const level = ws.workspaceLevel as WorkspaceLevel;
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
    scope = deriveDepartmentScope(ws.permissions, (assignments.data ?? []) as AssignmentRow[]);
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
