import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Workspace } from "./tenancy";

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
