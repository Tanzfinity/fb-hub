import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Tables } from "@/lib/supabase/database.types";
import { REQUESTED_PATH_HEADER, workspacePathOr } from "@/lib/requested-path";
import { getSessionClaims, verifyPath, type CurrentUser } from "./auth";
import { ForbiddenError, isPermissionKey, type PermissionKey } from "./permissions";
import { roleAccess } from "./role-access";
import type { ModuleKey } from "./modules";
import { fallbackWorkspaceLevel, isWorkspaceLevel, type WorkspaceLevel } from "./workspace-level";

export type { WorkspaceLevel } from "./workspace-level";
export { WORKSPACE_LEAD_PERMISSIONS } from "./workspace-level";

export type Workspace = {
  user: CurrentUser;
  organisation: Tables<"organisations">;
  membershipId: string;
  role: { id: string; key: string; name: string };
  permissions: ReadonlySet<PermissionKey>;
  /** Modules this person can use: granted, switched on and allowed for their departments. */
  enabledModules: ReadonlySet<ModuleKey>;
  /** Modules the business has granted and switched on (Settings → Modules). */
  orgModules: ReadonlySet<ModuleKey>;
  /** Modules granted to the business now (contract), switched on or not. */
  grantedModules: ReadonlySet<ModuleKey>;
  /** The business's current plan, if any (validTo is the exclusive contract end). */
  plan: { name: string; validTo: string | null } | null;
  /** Organisations the user belongs to (for the switcher). */
  organisations: OrganisationSummary[];
  /** Unread notifications in this organisation. */
  unreadCount: number;
  /** Properties the user is assigned to (property selector when not access_all). */
  assignedLocationIds: ReadonlySet<string>;
  /** Departments the user is assigned to (not archived). */
  departmentIds: ReadonlySet<string>;
  /** Kinds (departments.kind) of those departments. */
  departmentKinds: ReadonlySet<string>;
  /** Properties where an assignment has no department: the user works across the whole property. */
  wholePropertyLocationIds: ReadonlySet<string>;
  /** Departments the user runs (lead permission + can_manage_department rules, visible to them). */
  managedDepartmentIds: ReadonlySet<string>;
  /** Job positions on the user's assignments. */
  jobPositions: JobPositionSummary[];
  /** Management, department or staff experience (presentation only; see workspace-level.ts). */
  workspaceLevel: WorkspaceLevel;
  /** False when `workspaceLevel` is the app's fallback (the database has no level rule yet). */
  workspaceLevelFromDatabase: boolean;
  /**
   * The business's open properties the person can see (17/12/2026), ordered by name. Null when
   * the database has not sent them yet: callers then run their own query.
   */
  locations: WorkspaceLocation[] | null;
  /** Acceptable use policy versions the person accepted; null when the database has not sent them. */
  acceptedAupVersions: ReadonlySet<string> | null;
  /** The example business that visitors share; undefined when the database has not said. */
  sharedDemo?: boolean;
  /** Which demo this is; null for a real business, undefined when the database has not said. */
  demoKind?: DemoKind | null;
};

/** own: a business tries its own workspace; sample: a private copy of the example business; shared: the example of Taventra Hub itself; visitor: from before 30/12/2026. */
export type DemoKind = "own" | "sample" | "shared" | "visitor";

export type EndedDemo = {
  slug: string;
  name: string;
  kind: "own" | "sample";
  ended_at: string;
  /** own: everything is kept until then; null once it is being deleted */
  kept_until: string | null;
};

/** A demo of mine that is over. Asking also closes it, when the job that does so hasn't been yet. */
export async function myEndedDemo(slug: string | null = null): Promise<EndedDemo | null> {
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("my_ended_demo", { p_slug: slug }));
  return data as EndedDemo | null;
}

export type WorkspaceLocation = { id: string; name: string; created_at: string };

export type JobPositionSummary = { id: string; name: string };

export type OrganisationSummary = Pick<Tables<"organisations">, "id" | "name" | "slug">;

/** Organisations the signed-in user belongs to (RLS returns only theirs). */
export const listMyOrganisations = cache(async (): Promise<OrganisationSummary[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organisations")
    .select("id, name, slug")
    .is("archived_at", null)
    .order("name");
  if (error) throw error;
  return data ?? [];
});

/**
 * Resolves the workspace for an organisation slug for the signed-in user.
 * Returns 404 when the organisation does not exist OR the user is not an
 * active member — the two are deliberately indistinguishable.
 */
export const getWorkspace = cache(async (slug: string): Promise<Workspace> => {
  const claims = await getSessionClaims();
  if (!claims) redirect(`/sign-in?next=${encodeURIComponent(`/app/${slug}`)}`);
  const supabase = await createClient();

  // One round trip; runs under the caller's RLS (see workspace_context in SQL).
  const { data, error } = await supabase.rpc("workspace_context", { p_slug: slug });
  // A slow or failed database is not "Page not found": throw so the error page offers a retry.
  if (error) throw new Error(`Workspace could not be loaded (${error.code ?? "unknown"})`);
  const ctx = data as WorkspaceContext | null;
  if (!ctx?.organisation || !ctx.role) {
    // A member of a suspended business gets an explanation instead of "Page not found".
    const { data: suspended } = await loaded(
      supabase.rpc("my_suspended_workspace", { p_slug: slug }),
    );
    if (suspended) redirect(`/suspended/${encodeURIComponent(slug)}`);
    notFound();
  }
  // A demo that the owner gave ends to the minute; the job that closes it comes up to ten minutes later.
  const ends = ctx.demo_kind && ctx.organisation.demo_expires_at;
  if (ends && Date.parse(ends) <= Date.now() && (await myEndedDemo(slug)))
    redirect(`/suspended/${encodeURIComponent(slug)}`);
  // An authenticator app, but only the password so far: the code first, then the page asked for.
  // Pages, actions and route handlers all come through here.
  if (ctx.two_step_pending) {
    const asked = (await headers()).get(REQUESTED_PATH_HEADER);
    redirect(verifyPath(workspacePathOr(asked, `/app/${ctx.organisation.slug}`)));
  }

  return {
    user: {
      ...claims,
      fullName: ctx.profile?.preferred_name ?? ctx.profile?.full_name ?? null,
    },
    organisation: ctx.organisation,
    membershipId: ctx.membership_id,
    role: ctx.role,
    permissions: new Set(ctx.permissions.filter(isPermissionKey)),
    enabledModules: new Set(ctx.modules as ModuleKey[]),
    orgModules: new Set((ctx.org_modules ?? []) as ModuleKey[]),
    grantedModules: new Set((ctx.granted_modules ?? []) as ModuleKey[]),
    plan: ctx.plan ? { name: ctx.plan.name, validTo: ctx.plan.valid_to } : null,
    organisations: ctx.organisations,
    unreadCount: ctx.unread ?? 0,
    assignedLocationIds: new Set(ctx.assigned_location_ids),
    departmentIds: new Set(ctx.department_ids ?? []),
    departmentKinds: new Set(ctx.department_kinds ?? []),
    wholePropertyLocationIds: new Set(ctx.whole_property_location_ids ?? []),
    managedDepartmentIds: new Set(ctx.managed_department_ids ?? []),
    jobPositions: ctx.job_positions ?? [],
    // A database without the 10/12/2026 migration has no level yet: keep today's split.
    workspaceLevel: isWorkspaceLevel(ctx.workspace_level)
      ? ctx.workspace_level
      : fallbackWorkspaceLevel(new Set(ctx.permissions)),
    workspaceLevelFromDatabase: isWorkspaceLevel(ctx.workspace_level),
    // A database without the 17/12/2026 migration sends neither: fall back to the old queries.
    locations: Array.isArray(ctx.locations) ? ctx.locations : null,
    sharedDemo: ctx.shared_demo,
    demoKind: ctx.demo_kind,
    acceptedAupVersions: Array.isArray(ctx.aup_versions) ? new Set(ctx.aup_versions) : null,
  };
});

type WorkspaceContext = {
  organisation: Tables<"organisations">;
  membership_id: string;
  role: { id: string; key: string; name: string };
  permissions: string[];
  modules: string[];
  org_modules?: string[];
  granted_modules?: string[];
  plan?: { name: string; valid_to: string | null } | null;
  profile: { full_name: string | null; preferred_name: string | null } | null;
  organisations: OrganisationSummary[];
  unread: number;
  assigned_location_ids: string[];
  // Added 10/12/2026 (optional until the migration is applied everywhere).
  department_ids?: string[];
  department_kinds?: string[];
  whole_property_location_ids?: string[];
  managed_department_ids?: string[];
  job_positions?: JobPositionSummary[];
  workspace_level?: string;
  // Added 17/12/2026 (optional until the migration is applied everywhere).
  locations?: WorkspaceLocation[];
  aup_versions?: string[];
  // Added 05/01/2027 (optional until the migration is applied everywhere).
  two_step_pending?: boolean;
  // Added 18/01/2027 (optional until the migration is applied everywhere).
  shared_demo?: boolean;
  // Added 20/01/2027 (optional until the migration is applied everywhere).
  demo_kind?: DemoKind | null;
};

export function can(workspace: Workspace, permission: PermissionKey): boolean {
  return workspace.permissions.has(permission);
}

/** Server-side permission guard for actions. RLS enforces the same rule again. */
export function requirePermission(workspace: Workspace, permission: PermissionKey): void {
  if (!can(workspace, permission)) throw new ForbiddenError(permission);
}

/** Server-side module guard for module routes: disabled modules behave as not found. */
export function requireModule(workspace: Workspace, module: ModuleKey): void {
  if (!workspace.enabledModules.has(module)) notFound();
}

/** The example business that visitors share through one sign-in (told by the database; before 18/01/2027, a demo without an end). */
export function isShowcase({ organisation, sharedDemo }: Workspace): boolean {
  return sharedDemo ?? (organisation.is_demo && !organisation.demo_expires_at);
}

/** Whether the user may open any part of Settings. */
export function canSeeSettings(workspace: Workspace): boolean {
  return (
    can(workspace, "org.manage") ||
    can(workspace, "people.view") ||
    can(workspace, "modules.manage") ||
    can(workspace, "locations.manage") ||
    can(workspace, "roles.manage") ||
    // Settings → Integrations (the pms_sync_failed alert links there). A permission key only;
    // whether the module is on is checked by the page and the settings menu.
    can(workspace, "pms.manage") ||
    // Settings → Integrations → Connections (a Core permission, no module).
    can(workspace, "integrations.manage")
  );
}

/** Permissions that mean someone runs a team rather than working a shift. */
const TEAM_LEAD_PERMISSIONS: PermissionKey[] = [
  "checklists.manage",
  "actions.resolve",
  "tasks.manage",
  "handovers.acknowledge",
  "staff.manage",
  "incidents.manage",
  "briefings.publish",
];

/**
 * Frontline staff get the phone-first staff home instead of the manager
 * overview. Decided by permissions, never by role name. (Presentation only —
 * RLS and server actions enforce access.)
 */
export function isFrontline(workspace: Workspace): boolean {
  return !canSeeSettings(workspace) && !TEAM_LEAD_PERMISSIONS.some((p) => can(workspace, p));
}

/**
 * Which workspace the person gets: management, department or staff. The single rule
 * private.workspace_level() in SQL, from permissions and assignments (never role names); see
 * workspace-level.ts. Presentation only — RLS and server actions enforce access. isFrontline()
 * is a separate menu rule (Settings and team-lead keys) and does not decide the level.
 */
export function workspaceLevel(workspace: Workspace): WorkspaceLevel {
  return workspace.workspaceLevel;
}

/** Roles the current user may assign: active roles whose every permission they hold. */
export async function getAssignableRoles(workspace: Workspace) {
  const supabase = await createClient();
  const [{ data: roles }, { data: perms }] = await Promise.all([
    loaded(
      supabase
        .from("roles")
        .select("id, key, name, is_system, archived_at, description")
        .eq("organisation_id", workspace.organisation.id)
        .order("is_system", { ascending: false })
        .order("name"),
    ),
    // Every row: a cut-off list would show permissions as unticked, and saving
    // the role editor would then remove them.
    loaded(
      fetchAll((a, b) =>
        supabase
          .from("role_permissions")
          .select("role_id, permission_key")
          .eq("organisation_id", workspace.organisation.id)
          .order("role_id")
          .order("permission_key")
          .range(a, b),
      ),
    ),
  ]);
  const byRole = new Map<string, string[]>();
  for (const p of perms ?? []) {
    byRole.set(p.role_id, [...(byRole.get(p.role_id) ?? []), p.permission_key]);
  }
  return roleAccess(roles ?? [], byRole, workspace.permissions);
}
