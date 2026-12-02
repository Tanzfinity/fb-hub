import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "./tenancy";

export type Property = { id: string; name: string; created_at?: string };

/** Cookie holding the selected property for one organisation. */
export const propertyCookie = (organisationId: string) => `fbhub-property-${organisationId}`;

/**
 * Properties (the `locations` table) the user works at: all active ones with
 * locations.access_all, otherwise their assigned ones. RLS still applies to every
 * query; this only decides what the selector offers.
 */
export const listMyProperties = cache(async (ws: Workspace): Promise<Property[]> => {
  const supabase = await createClient();
  const { data: all } = await supabase
    .from("locations")
    .select("id, name, created_at")
    .eq("organisation_id", ws.organisation.id)
    .is("archived_at", null)
    .order("name");
  if (!all?.length || can(ws, "locations.access_all")) return all ?? [];
  const { data: mine } = await supabase
    .from("employee_assignments")
    .select("location_id")
    .eq("membership_id", ws.membershipId);
  const ids = new Set((mine ?? []).map((a) => a.location_id));
  return all.filter((l) => ids.has(l.id));
});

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
