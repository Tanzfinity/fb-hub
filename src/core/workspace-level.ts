import type { PermissionKey } from "./permissions";

/**
 * The three workspace experiences. Worked out in SQL by workspace_context() from permissions and
 * assignments only (never role names):
 * - management: holds locations.access_all or departments.access_all, and a lead permission;
 * - department: otherwise holds a lead permission and runs at least one department
 *   (private.can_manage_department rules: an assignment to it, or a whole-property assignment
 *   at its property);
 * - staff: everyone else.
 * Presentation only: RLS and server actions enforce access.
 */
export type WorkspaceLevel = "management" | "department" | "staff";

export const WORKSPACE_LEVELS: readonly WorkspaceLevel[] = ["management", "department", "staff"];

export function isWorkspaceLevel(value: unknown): value is WorkspaceLevel {
  return typeof value === "string" && (WORKSPACE_LEVELS as readonly string[]).includes(value);
}

/**
 * Lead permissions: the keys that open Settings plus the team-lead keys (the same keys
 * isFrontline() uses). Mirrors private.workspace_lead_permissions() in
 * supabase/migrations/20261210200300_workspace_context_levels.sql; a test keeps them equal.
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
