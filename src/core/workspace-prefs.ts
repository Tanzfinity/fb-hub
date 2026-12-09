import "server-only";
import { getLogger } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "./tenancy";
import {
  layoutFor,
  preferenceDocSchema,
  resolveTemplate,
  surfaceSchema,
  type PreferenceDoc,
  type ResolvedTemplate,
  type Surface,
  type TemplateRow,
} from "./workspace-prefs-core";

export * from "./workspace-prefs-core";

const NO_TEMPLATE: ResolvedTemplate = { doc: null, mandatoryKeys: [], source: null };

/**
 * The signed-in person's own preference for a surface, or null (none saved, unreadable or not
 * valid any more). RLS returns only their own row. Save and reset are in workspace-prefs-actions.ts.
 */
export async function getPreference(
  ws: Workspace,
  surface: Surface,
): Promise<PreferenceDoc | null> {
  if (!surfaceSchema.safeParse(surface).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("member_preferences")
    .select("doc")
    .eq("membership_id", ws.membershipId)
    .eq("surface", surface)
    .maybeSingle();
  if (error) {
    // A preference is a convenience: fall back to the default layout.
    getLogger().warn("workspace_prefs.read_failed", { code: error.code });
    return null;
  }
  const parsed = preferenceDocSchema.safeParse(data?.doc);
  return parsed.success ? parsed.data : null;
}

/**
 * The business's default layout for this person and surface: organisation → role → department
 * kind → job position, most specific wins; mandatory keys from all of them.
 */
export async function getTemplate(ws: Workspace, surface: Surface): Promise<ResolvedTemplate> {
  if (!surfaceSchema.safeParse(surface).success) return NO_TEMPLATE;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("workspace_templates")
    .select("scope, scope_key, doc, mandatory_keys")
    .eq("organisation_id", ws.organisation.id)
    .eq("surface", surface)
    .order("scope")
    .order("scope_key");
  if (error) {
    getLogger().warn("workspace_prefs.template_read_failed", { code: error.code });
    return NO_TEMPLATE;
  }
  return resolveTemplate((data ?? []) as TemplateRow[], {
    roleId: ws.role.id,
    departmentKinds: ws.departmentKinds,
    jobPositionIds: ws.jobPositions.map((p) => p.id),
  });
}

/**
 * The items a person sees on a surface, in their order: `allowed` must already be filtered by
 * permission and module. The template and preference can only reorder or hide them.
 */
export async function getLayout<T extends { key: string }>(
  ws: Workspace,
  surface: Surface,
  allowed: T[],
): Promise<T[]> {
  const [template, pref] = await Promise.all([
    getTemplate(ws, surface),
    getPreference(ws, surface),
  ]);
  return layoutFor(allowed, template, pref);
}
