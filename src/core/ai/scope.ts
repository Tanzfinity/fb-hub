import type { Supabase } from "@/core/server-action";

/**
 * Who is asking, as the AI Core sees it: their workspace level and departments.
 *
 * The workspace level has ONE source: the SQL rule private.workspace_level(org), returned by
 * workspace_context() as `ws.workspaceLevel`
 * (supabase/migrations/20261210600200_workspace_level_rule.sql, described in
 * src/core/workspace-level.ts and docs/SECURITY.md §1af). Nothing here works a level out again
 * or caps it (review I2/M1, 09/12/2026): the app's pages, the assistant's tool policy and the
 * database audit (ai_run_tool_call) all use that one answer. An unknown or missing level is
 * "staff" (fails closed).
 *
 * The level is a second layer on top of each tool's permission check, the property boundary and
 * RLS, never a replacement for them.
 *
 * Department scoping stays here: which departments the person is assigned to, whether they see
 * every department at their properties, and which they run (managedDepartmentIds, from
 * workspace_context; always empty at staff level).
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

/** The level's key lists live with the rule (src/core/workspace-level.ts); re-exported for tests. */
export {
  WORKSPACE_MANAGEMENT_PERMISSIONS as MANAGEMENT_PERMISSIONS,
  WORKSPACE_SUPERVISOR_PERMISSIONS as LEAD_PERMISSIONS,
  WORKSPACE_REPORTS_PERMISSION as REPORTS_PERMISSION,
} from "@/core/workspace-level";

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

/**
 * Department scope from permissions and the person's own assignments, at the level the
 * workspace gives (never worked out here). Pure.
 */
export function deriveDepartmentScope(
  permissions: ReadonlySet<string>,
  assignments: readonly AssignmentRow[],
  workspaceLevel: WorkspaceLevel,
): DepartmentScope {
  const departmentIds = new Set(
    assignments.map((a) => a.department_id).filter((d): d is string => Boolean(d)),
  );
  const unscopedAssignment = assignments.some((a) => a.department_id === null);
  const allDepartments =
    ALL_DEPARTMENT_PERMISSIONS.some((p) => permissions.has(p)) || unscopedAssignment;
  return {
    workspaceLevel,
    allDepartments,
    departmentIds,
    managedDepartmentIds: workspaceLevel === "staff" ? new Set() : new Set(departmentIds),
  };
}

/** The workspace fields this adapter reads (the department ones are optional). */
export type WorkspaceLike = {
  organisation: { id: string };
  membershipId: string;
  permissions: ReadonlySet<string>;
  workspaceLevel?: unknown;
  /** False when the level is the app's fallback (the database has no level rule yet). */
  workspaceLevelFromDatabase?: unknown;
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
 * The department scope for the AI Core. The level is the workspace's own (`ws.workspaceLevel`,
 * from the SQL rule), used as it is; an unknown or missing level is "staff". Departments come
 * from the workspace's fields when present, otherwise from the person's assignments (one query,
 * the person's session, RLS). Department names (for the prompt) are read in the same round trip.
 */
export async function resolveDepartmentScope(
  ws: WorkspaceLike,
  db: Supabase,
): Promise<ResolvedDepartmentScope> {
  const org = ws.organisation.id;
  // A fallback level (no level rule in the database yet) is never trusted by the AI: staff.
  const level: WorkspaceLevel =
    ws.workspaceLevelFromDatabase !== false && isLevel(ws.workspaceLevel)
      ? ws.workspaceLevel
      : "staff";
  const wsDepartments = idSet(ws.departmentIds);

  const [assignments, departments] = await Promise.all([
    wsDepartments === null
      ? db
          .from("employee_assignments")
          .select("department_id")
          .eq("organisation_id", org)
          .eq("membership_id", ws.membershipId)
      : null,
    db.from("departments").select("id, name").eq("organisation_id", org).order("name"),
  ]);

  let scope: DepartmentScope;
  if (wsDepartments !== null) {
    scope = {
      workspaceLevel: level,
      // Without an explicit flag, only the permissions open every department (fails closed).
      allDepartments:
        typeof ws.allDepartments === "boolean"
          ? ws.allDepartments
          : ALL_DEPARTMENT_PERMISSIONS.some((p) => ws.permissions.has(p)),
      departmentIds: wsDepartments,
      managedDepartmentIds:
        level === "staff" ? new Set() : (idSet(ws.managedDepartmentIds) ?? new Set<string>()),
    };
  } else {
    if (!assignments || assignments.error) {
      throw new Error("Could not read the person's assignments");
    }
    scope = deriveDepartmentScope(
      ws.permissions,
      (assignments.data ?? []) as AssignmentRow[],
      level,
    );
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
