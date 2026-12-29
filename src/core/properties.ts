import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { hasDepartmentMenu } from "./home-rule";
import { can, type Workspace } from "./tenancy";
import { resolveScope } from "./property-scope";

export type Property = { id: string; name: string; created_at?: string };

/** Cookie holding the selected property for one organisation. */
export const propertyCookie = (organisationId: string) => `fbhub-property-${organisationId}`;

/** Cookie set to `all` when someone chose "All properties" on the overview. */
export const propertyScopeCookie = (organisationId: string) => `fbhub-scope-${organisationId}`;

export type PropertyScope = {
  mode: "one" | "all";
  current: Property | null;
  properties: Property[];
  locationIds: string[];
};

/**
 * Properties (the `locations` table) the user works at: all active ones with
 * locations.access_all, otherwise their assigned ones. RLS still applies to every
 * query; this only decides what the selector offers. The list normally comes with the
 * workspace (workspace_context, 17/12/2026); an older database gets its own query.
 */
export const listMyProperties = cache(async (ws: Workspace): Promise<Property[]> => {
  const all = ws.locations ?? (await queryLocations(ws.organisation.id));
  if (!all?.length || can(ws, "locations.access_all")) return all ?? [];
  return all.filter((l) => ws.assignedLocationIds.has(l.id));
});

async function queryLocations(organisationId: string): Promise<Property[] | null> {
  const supabase = await createClient();
  const { data } = await loaded(
    supabase
      .from("locations")
      .select("id, name, created_at")
      .eq("organisation_id", organisationId)
      .is("archived_at", null)
      .order("name"),
  );
  return data;
}

/**
 * The property the user is working in: their saved choice if still valid,
 * otherwise the earliest-created one (normally the main site). Null when the
 * organisation has none they can use.
 */
export const getCurrentProperty = cache(
  async (ws: Workspace): Promise<{ current: Property | null; properties: Property[] }> => {
    const properties = await listMyProperties(ws);
    const saved = (await cookies()).get(propertyCookie(ws.organisation.id))?.value;
    const earliest = [...properties].sort((a, b) =>
      (a.created_at ?? "").localeCompare(b.created_at ?? ""),
    )[0];
    const current = properties.find((p) => p.id === saved) ?? earliest ?? null;
    return { current, properties };
  },
);

/**
 * What the overview covers: every property the person can use when they chose
 * "All properties" (and have two or more), otherwise the current property.
 * Other pages keep using `getCurrentProperty`. Someone limited to their departments has no
 * Overview, so an old "All properties" choice never applies to them.
 */
export const getPropertyScope = cache(async (ws: Workspace): Promise<PropertyScope> => {
  const [{ current, properties }, jar] = await Promise.all([getCurrentProperty(ws), cookies()]);
  const saved = hasDepartmentMenu(ws)
    ? undefined
    : jar.get(propertyScopeCookie(ws.organisation.id))?.value;
  return { ...resolveScope(saved, current, properties), current, properties };
});
