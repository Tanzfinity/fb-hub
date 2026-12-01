import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";
import { requireUser, type CurrentUser } from "./auth";
import { ForbiddenError, isPermissionKey, type PermissionKey } from "./permissions";
import type { ModuleKey } from "./modules";

export type Workspace = {
  user: CurrentUser;
  organisation: Tables<"organisations">;
  membershipId: string;
  role: { id: string; key: string; name: string };
  permissions: ReadonlySet<PermissionKey>;
  enabledModules: ReadonlySet<ModuleKey>;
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
  const user = await requireUser(`/app/${slug}`);
  const supabase = await createClient();

  const { data: organisation } = await supabase
    .from("organisations")
    .select("*")
    .eq("slug", slug.toLowerCase())
    .is("archived_at", null)
    .maybeSingle();
  if (!organisation) notFound();

  const { data: membership } = await supabase
    .from("memberships")
    .select("id, status, role:roles!memberships_role_id_organisation_id_fkey (id, key, name)")
    .eq("organisation_id", organisation.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership || membership.status !== "active" || !membership.role) notFound();

  const [{ data: rolePermissions }, { data: modules }] = await Promise.all([
    supabase.from("role_permissions").select("permission_key").eq("role_id", membership.role.id),
    supabase
      .from("organisation_modules")
      .select("module_key")
      .eq("organisation_id", organisation.id)
      .is("disabled_at", null),
  ]);

  return {
    user,
    organisation,
    membershipId: membership.id,
    role: membership.role,
    permissions: new Set(
      (rolePermissions ?? []).map((r) => r.permission_key).filter(isPermissionKey),
    ),
    enabledModules: new Set((modules ?? []).map((m) => m.module_key as ModuleKey)),
  };
});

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
