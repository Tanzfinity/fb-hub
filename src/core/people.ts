import "server-only";
import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { fetchAll, fetchInChunks } from "@/lib/supabase/fetch-all";
import { hrCovers, reachesPerson, type PlaceOfWork } from "./department-access";
import { can, type Workspace } from "./tenancy";

export type Person = { userId: string; name: string; roleId: string };

type MemberRow = { id: string; user_id: string; role_id: string };

/** Active memberships of the organisation, once per request. */
const activeMemberships = cache(async (orgId: string): Promise<MemberRow[]> => {
  const supabase = await createClient();
  const { data } = await loaded(
    fetchAll<MemberRow>((from, to) =>
      supabase
        .from("memberships")
        .select("id, user_id, role_id")
        .eq("organisation_id", orgId)
        .eq("status", "active")
        .order("id")
        .range(from, to),
    ),
  );
  return data ?? [];
});

/**
 * Active members with display names (RLS: only the caller's organisation). Someone with no name is
 * "Unnamed colleague", never their email address; for addresses see `staffEmails()`.
 * Cached per request: several widgets on one page use it.
 */
export const listPeople = cache(async (ws: Workspace): Promise<Person[]> => {
  const supabase = await createClient();
  const memberships = await activeMemberships(ws.organisation.id);
  const ids = (memberships ?? []).map((m) => m.user_id);
  if (ids.length === 0) return [];
  const { data: profiles } = await loaded(
    fetchInChunks(ids, 200, (chunk) =>
      supabase.from("profiles").select("id, full_name, preferred_name").in("id", chunk),
    ),
  );
  const t = await getTranslations("common");
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return (memberships ?? [])
    .map((m) => {
      const p = byId.get(m.user_id);
      return {
        userId: m.user_id,
        roleId: m.role_id,
        name: p?.preferred_name || p?.full_name || t("unnamedColleague"),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
});

export type FormerPerson = { userId: string; membershipId: string; name: string };

/**
 * People who no longer work here, for the names on records only: never offer them in a picker.
 * Somebody erased ten years after they were deleted is called "Former colleague".
 */
export const listFormerPeople = cache(async (ws: Workspace): Promise<FormerPerson[]> => {
  const supabase = await createClient();
  const { data: gone } = await loaded(
    fetchAll((from, to) =>
      supabase
        .from("memberships")
        .select("id, user_id")
        .eq("organisation_id", ws.organisation.id)
        .neq("status", "active")
        .order("id")
        .range(from, to),
    ),
  );
  if (!gone?.length) return [];
  const { data: profiles } = await loaded(
    fetchInChunks(
      gone.map((m) => m.user_id),
      200,
      (chunk) => supabase.from("profiles").select("id, full_name, preferred_name").in("id", chunk),
    ),
  );
  const t = await getTranslations("common");
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return gone.map((m) => {
    const p = byId.get(m.user_id);
    return {
      userId: m.user_id,
      membershipId: m.id,
      name: p?.preferred_name || p?.full_name || t("unnamedColleague"),
    };
  });
});

/**
 * Everyone who ever worked here, for the name of who did something on a record. Never for a list to
 * choose from (see `listPeople` and `withCurrent`). The last entry, without an id, is "Former
 * colleague": `displayName` gives it when a record has nobody any more, because they were erased.
 */
export async function listPeopleEver(ws: Workspace): Promise<{ userId: string; name: string }[]> {
  const [people, former, t] = await Promise.all([
    listPeople(ws),
    listFormerPeople(ws),
    getTranslations("common"),
  ]);
  return [...people, ...former, { userId: "", name: t("formerColleague") }];
}

/**
 * The people to choose from, and whoever has the work now when they left: without them the list
 * would show somebody else as chosen, and saving would give it to that person.
 */
export async function withCurrent(
  ws: Workspace,
  people: Person[],
  userId: string | null | undefined,
): Promise<{ userId: string; name: string }[]> {
  if (!userId || people.some((p) => p.userId === userId)) return people;
  const [everyone, t] = await Promise.all([listPeopleEver(ws), getTranslations("common")]);
  return [{ userId, name: t("leftName", { name: displayName(everyone, userId) }) }, ...people];
}

/**
 * The name of a person in the list. With `listPeopleEver` it is never empty, so ask it only about
 * something that somebody did; with `listPeople` nobody and somebody who left are "".
 */
export function displayName(
  people: { userId: string; name: string }[],
  userId: string | null | undefined,
) {
  const nameOf = (id: string) => people.find((p) => p.userId === id)?.name;
  return (userId ? nameOf(userId) : undefined) ?? nameOf("") ?? "";
}

export type TeamMember = Person & {
  membershipId: string;
  roleName: string;
  locationIds: string[];
  /**
   * Whether this person's staff records are the caller's to see (own, or reachesPerson). Everyone
   * else at the property is here for their name only: the database hides their records, so a screen
   * must leave them out rather than show "none" or "0 of 6".
   */
  inReach: boolean;
  /** Whether they are in the caller's HR and pay reach (own, or hrCovers), for pay.manage and hr.view. */
  inHrReach: boolean;
};

/**
 * People whose names the caller may see: everyone with locations.access_all, otherwise people
 * sharing one of the caller's sites. `inReach` marks those whose staff records they may see.
 * (RLS remains the real control.)
 */
export const listTeam = cache(async (ws: Workspace): Promise<TeamMember[]> => {
  const supabase = await createClient();
  const [people, memberships, { data: assignments }, { data: roles }] = await Promise.all([
    listPeople(ws),
    activeMemberships(ws.organisation.id),
    loaded(
      fetchAll((from, to) =>
        supabase
          .from("employee_assignments")
          .select("membership_id, location_id, department_id, added_from_elsewhere")
          .eq("organisation_id", ws.organisation.id)
          .order("membership_id")
          .order("id")
          .range(from, to),
      ),
    ),
    loaded(supabase.from("roles").select("id, name").eq("organisation_id", ws.organisation.id)),
  ]);
  const roleName = new Map((roles ?? []).map((r) => [r.id, r.name]));
  const sites = new Map<string, string[]>();
  const places = new Map<string, PlaceOfWork[]>();
  for (const a of assignments ?? []) {
    sites.set(a.membership_id, [...(sites.get(a.membership_id) ?? []), a.location_id]);
    places.set(a.membership_id, [...(places.get(a.membership_id) ?? []), a]);
  }
  const mine = new Set(sites.get(ws.membershipId) ?? []);
  const allSites = can(ws, "locations.access_all");

  return people
    .map((p) => {
      const membershipId = memberships.find((m) => m.user_id === p.userId)?.id ?? "";
      return {
        ...p,
        membershipId,
        roleName: roleName.get(p.roleId) ?? "",
        locationIds: sites.get(membershipId) ?? [],
        inReach:
          membershipId === ws.membershipId ||
          reachesPerson(ws, mine, places.get(membershipId) ?? []),
        inHrReach:
          membershipId === ws.membershipId || hrCovers(ws, mine, places.get(membershipId) ?? []),
      };
    })
    .filter(
      (m) =>
        m.membershipId &&
        (m.membershipId === ws.membershipId || allSites || m.locationIds.some((l) => mine.has(l))),
    );
});
