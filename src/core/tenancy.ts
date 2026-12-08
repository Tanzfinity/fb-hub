import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Tables } from "@/lib/supabase/database.types";
import { getSessionClaims, type CurrentUser } from "./auth";
import { redirect } from "next/navigation";
import { ForbiddenError, isPermissionKey, type PermissionKey } from "./permissions";
import type { ModuleKey } from "./modules";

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
};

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
  const { data } = await supabase.rpc("workspace_context", { p_slug: slug });
  const ctx = data as WorkspaceContext | null;
  if (!ctx?.organisation || !ctx.role) {
    // A member of a suspended business gets an explanation instead of "Page not found".
    const { data: suspended } = await supabase.rpc("my_suspended_workspace", { p_slug: slug });
    if (suspended) redirect(`/suspended/${encodeURIComponent(slug)}`);
    notFound();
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

/** Roles the current user may assign: active roles whose every permission they hold. */
export async function getAssignableRoles(workspace: Workspace) {
  const supabase = await createClient();
  const [{ data: roles }, { data: perms }] = await Promise.all([
    supabase
      .from("roles")
      .select("id, key, name, is_system, archived_at, description")
      .eq("organisation_id", workspace.organisation.id)
      .order("is_system", { ascending: false })
      .order("name"),
    // Every row: a cut-off list would show permissions as unticked, and saving
    // the role editor would then remove them.
    fetchAll((a, b) =>
      supabase
        .from("role_permissions")
        .select("role_id, permission_key")
        .eq("organisation_id", workspace.organisation.id)
        .order("role_id")
        .order("permission_key")
        .range(a, b),
    ),
  ]);
  const byRole = new Map<string, string[]>();
  for (const p of perms ?? []) {
    byRole.set(p.role_id, [...(byRole.get(p.role_id) ?? []), p.permission_key]);
  }
  // Mirrors private.holds_all_role_permissions(): whoever holds allergens.assign
  // may appoint the Head Chef without holding the allergen permissions themselves.
  const canAppointHeadChef = workspace.permissions.has("allergens.assign");
  const holds = (k: string) =>
    isPermissionKey(k) &&
    (workspace.permissions.has(k) ||
      (canAppointHeadChef && (k === "allergens.manage" || k === "allergens.approve")));
  const all = (roles ?? []).map((r) => {
    const keys = byRole.get(r.id) ?? [];
    // holdsAll: you hold every permission of the role (you may edit, archive or
    // restore it). assignable: holdsAll and not archived (you may give it out).
    const holdsAll = keys.every(holds);
    return {
      ...r,
      permissionKeys: keys,
      holdsAll,
      assignable: !r.archived_at && holdsAll,
    };
  });
  return all;
}
