import type { PermissionKey } from "./permissions";

/**
 * The three workspace experiences. ONE rule decides, in SQL: private.workspace_level(org)
 * (supabase/migrations/20261210600200_workspace_level_rule.sql), returned by workspace_context()
 * and read here as `ws.workspaceLevel`. The assistant's tool policy and the database audit use the
 * same answer. Permissions and assignments only, never role names:
 * - management: reports.view AND a management-grade key (WORKSPACE_MANAGEMENT_PERMISSIONS) AND
 *   not limited to departments (locations.access_all, or an assignment with no department).
 *   departments.access_all alone does not count (owner decision I1);
 * - department: reports.view AND a management- or supervisor-grade key AND runs at least one
 *   department (private.can_manage_department rules: departments/locations.access_all, an
 *   assignment to it, or a whole-property assignment at its property);
 * - staff: everyone else. people.view and the Settings keys never set the level.
 * Presentation and a second layer for the assistant only: RLS and server actions enforce access.
 */
export type WorkspaceLevel = "management" | "department" | "staff";

export const WORKSPACE_LEVELS: readonly WorkspaceLevel[] = ["management", "department", "staff"];

export function isWorkspaceLevel(value: unknown): value is WorkspaceLevel {
  return typeof value === "string" && (WORKSPACE_LEVELS as readonly string[]).includes(value);
}

/** Needed for any level above staff (mirrors private.workspace_level). */
export const WORKSPACE_REPORTS_PERMISSION = "reports.view" as const satisfies PermissionKey;

/**
 * Management-grade keys: held by people who run a property or a department. Mirrors
 * private.workspace_management_permissions() (20261210600200); a test keeps them equal.
 */
export const WORKSPACE_MANAGEMENT_PERMISSIONS: readonly PermissionKey[] = [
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
 * Supervisor-grade keys: with reports.view they give department level at most. Mirrors
 * private.workspace_supervisor_permissions() (20261210600200); a test keeps them equal.
 */
export const WORKSPACE_SUPERVISOR_PERMISSIONS: readonly PermissionKey[] = [
  "tasks.manage",
  "incidents.manage",
  "actions.manage",
  "actions.resolve",
  "briefings.publish",
  "handovers.acknowledge",
];

/**
 * The keys that open Settings plus the team-lead keys (the keys isFrontline() uses). They no
 * longer set the level (20261210600200); kept only for fallbackWorkspaceLevel() below. Mirrors
 * private.workspace_lead_permissions() in 20261210200300; a test keeps them equal.
 */
export const WORKSPACE_LEAD_PERMISSIONS: readonly PermissionKey[] = [
  "org.manage",
  "people.view",
  "modules.manage",
  "locations.manage",
  "roles.manage",
  "pms.manage",
  "integrations.manage",
  "checklists.manage",
  "actions.resolve",
  "tasks.manage",
  "handovers.acknowledge",
  "staff.manage",
  "incidents.manage",
  "briefings.publish",
];

/**
 * Only for a database that has not got the 10/12/2026 migration yet (no workspace_level in
 * workspace_context): keeps today's two-way split, so nobody's home page changes.
 */
export function fallbackWorkspaceLevel(permissions: ReadonlySet<string>): WorkspaceLevel {
  return WORKSPACE_LEAD_PERMISSIONS.some((p) => permissions.has(p)) ? "management" : "staff";
}
