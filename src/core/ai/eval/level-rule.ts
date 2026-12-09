import type { AssignmentRow, WorkspaceLevel } from "../scope";
import {
  WORKSPACE_MANAGEMENT_PERMISSIONS,
  WORKSPACE_REPORTS_PERMISSION,
  WORKSPACE_SUPERVISOR_PERMISSIONS,
} from "@/core/workspace-level";

/**
 * TEST FIXTURES ONLY. The app never works a level out in TypeScript: it reads
 * `ws.workspaceLevel`, which workspace_context() takes from private.workspace_level()
 * (20261210600200). Tests that start from a permission set use this mirror of that rule to get
 * the level the database would give, so the fixtures cannot drift from it (the key lists are
 * shared and checked against the migration; supabase/tests/workspace_level_test.sql checks the
 * SQL side).
 *
 * "Runs at least one department" is simplified to what the departments RLS allows: a person with
 * locations.access_all, or with any assignment (the assigned department, or every department at
 * a whole-property assignment). departments.access_all with no assignment shows no property, so
 * no department.
 */
export function levelFromRule(
  permissions: ReadonlySet<string>,
  assignments: readonly AssignmentRow[],
): WorkspaceLevel {
  const reports = permissions.has(WORKSPACE_REPORTS_PERMISSION);
  const manages = WORKSPACE_MANAGEMENT_PERMISSIONS.some((p) => permissions.has(p));
  const supervises = WORKSPACE_SUPERVISOR_PERMISSIONS.some((p) => permissions.has(p));
  const unscoped =
    permissions.has("locations.access_all") || assignments.some((a) => a.department_id === null);
  const runsDepartment = permissions.has("locations.access_all") || assignments.length > 0;
  if (reports && manages && unscoped) return "management";
  if (reports && (manages || supervises) && runsDepartment) return "department";
  return "staff";
}
