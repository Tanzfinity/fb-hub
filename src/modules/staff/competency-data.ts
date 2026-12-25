import { nameRepeatedDepartments } from "@/core/department-labels";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { listTeam } from "@/core/people";
import type { Workspace } from "@/core/tenancy";
import {
  buildComplianceMatrix,
  type ComplianceFilter,
  type ComplianceItem,
  type ComplianceMatrix,
} from "./competency";

export type NamedRow = { id: string; name: string };

export type ComplianceData = {
  matrix: ComplianceMatrix;
  locations: NamedRow[];
  departments: (NamedRow & { location_id: string | null })[];
  roles: NamedRow[];
  typeCount: number;
  requirementCount: number;
  error: boolean;
};

/**
 * Everything the compliance page and its CSV need, in one round of parallel reads.
 * The database decides who is listed (public.competency_compliance_items applies the Staff
 * module, staff.view and location/department scope); the filters here only narrow it.
 */
export async function loadCompliance(ws: Workspace, f: ComplianceFilter): Promise<ComplianceData> {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const [items, team, assignments, locations, departments, roles, types, requirements] =
    await Promise.all([
      fetchAll<ComplianceItem>((from, to) =>
        supabase
          .rpc("competency_compliance_items", { p_org: org, p_within_days: f.days })
          .order("membership_id")
          .order("qualification_type_id")
          .range(from, to),
      ),
      listTeam(ws),
      fetchAll<{ membership_id: string; department_id: string | null }>((from, to) =>
        supabase
          .from("employee_assignments")
          .select("membership_id, department_id")
          .eq("organisation_id", org)
          .order("membership_id")
          .order("id")
          .range(from, to),
      ),
      supabase
        .from("locations")
        .select("id, name")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name"),
      supabase
        .from("departments")
        .select("id, name, location_id")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name"),
      supabase
        .from("roles")
        .select("id, name")
        .eq("organisation_id", org)
        .is("archived_at", null)
        .order("name"),
      supabase
        .from("qualification_types")
        .select("id", { count: "exact", head: true })
        .eq("organisation_id", org)
        .is("archived_at", null),
      supabase
        .from("qualification_requirements")
        .select("id", { count: "exact", head: true })
        .eq("organisation_id", org),
    ]);

  const depts = new Map<string, string[]>();
  for (const a of assignments.data ?? [])
    if (a.department_id)
      depts.set(a.membership_id, [...(depts.get(a.membership_id) ?? []), a.department_id]);
  const people = team.map((m) => ({
    membershipId: m.membershipId,
    name: m.name,
    roleId: m.roleId,
    roleName: m.roleName,
    locationIds: m.locationIds,
    departmentIds: depts.get(m.membershipId) ?? [],
  }));

  // Any failed read is an error: the page says so and the CSV route refuses (and records nothing)
  // rather than showing or exporting a partial or empty team. listTeam has no error of its own,
  // so a team that cannot be named while the database lists compliance rows counts as one too.
  const itemPeople = new Set((items.data ?? []).map((i) => i.membership_id));
  const named = new Set(people.map((p) => p.membershipId));
  const unnamed = [...itemPeople].some((id) => !named.has(id));
  const error = Boolean(
    items.error ||
    assignments.error ||
    locations.error ||
    departments.error ||
    roles.error ||
    types.error ||
    requirements.error ||
    unnamed,
  );

  return {
    matrix: buildComplianceMatrix(items.data ?? [], people, f),
    locations: locations.data ?? [],
    departments: nameRepeatedDepartments(departments.data ?? [], locations.data ?? []),
    roles: roles.data ?? [],
    typeCount: types.count ?? 0,
    requirementCount: requirements.count ?? 0,
    error,
  };
}
