import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import type { MenuScope } from "./department-menu";
import {
  hasDepartmentMenu,
  homeDepartmentIds,
  mainDepartmentId,
  sortHomeDepartments,
} from "./home-rule";
import { listMyProperties, propertyCookie } from "./properties";
import type { Workspace } from "./tenancy";

export { homeDepartmentIds, homeFor, onlyHomeDepartmentId, pickHomeDepartment } from "./home-rule";

export type HomeDepartment = {
  id: string;
  name: string;
  kind: string;
  /** Null: a department for the whole business. */
  location_id: string | null;
  locationName: string | null;
};

export type HomeDepartments =
  { ok: true; departments: HomeDepartment[]; mainId: string | null } | { ok: false };

/**
 * The departments the person runs and works in (not archived), and the one their home opens on.
 * Two small reads side by side, as the person (RLS). `{ ok: false }` when either fails, so the
 * page says it could not load instead of showing something else.
 */
export const loadHomeDepartments = cache(async (ws: Workspace): Promise<HomeDepartments> => {
  const ids = homeDepartmentIds(ws);
  if (ids.length === 0) return { ok: true, departments: [], mainId: null };
  const supabase = await createClient();
  const [depts, assignments, properties, jar] = await Promise.all([
    supabase
      .from("departments")
      .select("id, name, kind, location_id")
      .eq("organisation_id", ws.organisation.id)
      .in("id", ids)
      .is("archived_at", null)
      .order("name")
      .order("id"),
    supabase
      .from("employee_assignments")
      .select("department_id, location_id, is_main_department, is_primary")
      .eq("organisation_id", ws.organisation.id)
      .eq("membership_id", ws.membershipId)
      .order("id"),
    listMyProperties(ws),
    cookies(),
  ]);
  if (depts.error || assignments.error) {
    console.error("[home] departments could not be loaded", {
      code: (depts.error ?? assignments.error)?.code,
    });
    return { ok: false };
  }
  const names = new Map(properties.map((p) => [p.id, p.name]));
  const departments = sortHomeDepartments(
    (depts.data ?? []).map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      location_id: d.location_id,
      locationName: d.location_id ? (names.get(d.location_id) ?? null) : null,
    })),
  );
  const saved = jar.get(propertyCookie(ws.organisation.id))?.value ?? null;
  return {
    ok: true,
    departments,
    mainId: mainDepartmentId(departments, assignments.data ?? [], saved),
  };
});

const SPA_KEYS = ["spa.view", "spa.book", "spa.manage", "spa.consult"] as const;

/**
 * What the menu is narrowed to, or null when it is not (staff, and anyone wider than their
 * departments). The kinds come with the workspace, so this costs nothing except where the Spa
 * module is on and the person holds a spa permission: only then is one small read made, to see
 * whether one of their departments runs the spa (kept for the request). If that read fails the
 * Spa pages are left out of the menu: the safe side, since every spa page checks access itself.
 */
export const loadMenuScope = cache(async (ws: Workspace): Promise<MenuScope | null> => {
  if (!hasDepartmentMenu(ws)) return null;
  const scope = { kinds: [...ws.departmentKinds], spa: false };
  const ids = [...ws.departmentIds];
  if (!ids.length || !ws.enabledModules.has("spa") || !SPA_KEYS.some((k) => ws.permissions.has(k)))
    return scope;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("spa_settings")
    .select("department_id")
    .eq("organisation_id", ws.organisation.id)
    .in("department_id", ids)
    .limit(1);
  if (error) console.error("[home] spa departments could not be loaded", { code: error.code });
  return { ...scope, spa: !error && (data ?? []).length > 0 };
});
