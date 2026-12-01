import "server-only";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "./tenancy";

export type Person = { userId: string; name: string; email: string | null; roleId: string };

/** Active members with display names (RLS: only the caller's organisation). */
export async function listPeople(ws: Workspace): Promise<Person[]> {
  const supabase = await createClient();
  const { data: memberships } = await supabase
    .from("memberships")
    .select("user_id, role_id")
    .eq("organisation_id", ws.organisation.id)
    .eq("status", "active");
  const ids = (memberships ?? []).map((m) => m.user_id);
  if (ids.length === 0) return [];
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, full_name, preferred_name, email")
    .in("id", ids);
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return (memberships ?? [])
    .map((m) => {
      const p = byId.get(m.user_id);
      return {
        userId: m.user_id,
        roleId: m.role_id,
        email: p?.email ?? null,
        name: p?.preferred_name || p?.full_name || p?.email || "—",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
}

export function displayName(people: Person[], userId: string | null | undefined) {
  if (!userId) return "";
  return people.find((p) => p.userId === userId)?.name ?? "";
}

export type TeamMember = Person & {
  membershipId: string;
  roleName: string;
  locationIds: string[];
};

/**
 * Members whose staff records the caller may see: everyone with
 * locations.access_all, otherwise people sharing one of the caller's sites.
 * (Mirrors private.can_view_member; RLS remains the real control.)
 */
export async function listTeam(ws: Workspace): Promise<TeamMember[]> {
  const supabase = await createClient();
  const [people, { data: memberships }, { data: assignments }, { data: roles }] = await Promise.all(
    [
      listPeople(ws),
      supabase
        .from("memberships")
        .select("id, user_id")
        .eq("organisation_id", ws.organisation.id)
        .eq("status", "active"),
      supabase
        .from("employee_assignments")
        .select("membership_id, location_id")
        .eq("organisation_id", ws.organisation.id),
      supabase.from("roles").select("id, name").eq("organisation_id", ws.organisation.id),
    ],
  );
  const roleName = new Map((roles ?? []).map((r) => [r.id, r.name]));
  const sites = new Map<string, string[]>();
  for (const a of assignments ?? [])
    sites.set(a.membership_id, [...(sites.get(a.membership_id) ?? []), a.location_id]);
  const mine = new Set(sites.get(ws.membershipId) ?? []);
  const allSites = can(ws, "locations.access_all");

  return people
    .map((p) => {
      const membershipId = (memberships ?? []).find((m) => m.user_id === p.userId)?.id ?? "";
      return {
        ...p,
        membershipId,
        roleName: roleName.get(p.roleId) ?? "",
        locationIds: sites.get(membershipId) ?? [],
      };
    })
    .filter(
      (m) =>
        m.membershipId &&
        (m.membershipId === ws.membershipId || allSites || m.locationIds.some((l) => mine.has(l))),
    );
}
