/**
 * Competency compliance: who holds the qualifications their role or department requires.
 * Records of externally obtained qualifications only; there is no training here.
 * Pure functions (no database) so they can be unit-tested. The database works out each
 * status (public.competency_compliance_items); these helpers filter and arrange it.
 */

export const COMPLIANCE_STATUSES = ["missing", "expired", "expiring", "valid"] as const;
export type ComplianceStatus = (typeof COMPLIANCE_STATUSES)[number];

/** Windows offered for "expiring soon", in days. The database accepts 0–365. */
export const WINDOW_DAYS = [30, 60, 90] as const;
export const DEFAULT_WINDOW = 30;

export type ComplianceItem = {
  membership_id: string;
  qualification_type_id: string;
  qualification_name: string;
  status: ComplianceStatus;
  certificate_id: string | null;
  expires_on: string | null;
};

export type CompliancePerson = {
  membershipId: string;
  name: string;
  roleId: string;
  roleName: string;
  locationIds: string[];
  departmentIds: string[];
};

export type ComplianceFilter = {
  locationId: string | null;
  departmentId: string | null;
  roleId: string | null;
  /** Only people with something missing or expired. */
  gapsOnly: boolean;
  days: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);

/** Reads the page's filters from search parameters; anything unexpected falls back safely. */
export function parseComplianceFilter(
  sp: Record<string, string | string[] | undefined>,
): ComplianceFilter {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const days = Number(one("days"));
  return {
    locationId: uuidOrNull(one("location")),
    departmentId: uuidOrNull(one("department")),
    roleId: uuidOrNull(one("role")),
    gapsOnly: one("gaps") === "1",
    days: (WINDOW_DAYS as readonly number[]).includes(days) ? days : DEFAULT_WINDOW,
  };
}

/** Search parameters for a filter (used by the export link), defaults left out. */
export function complianceQuery(f: ComplianceFilter): string {
  const q = new URLSearchParams();
  if (f.locationId) q.set("location", f.locationId);
  if (f.departmentId) q.set("department", f.departmentId);
  if (f.roleId) q.set("role", f.roleId);
  if (f.gapsOnly) q.set("gaps", "1");
  if (f.days !== DEFAULT_WINDOW) q.set("days", String(f.days));
  const s = q.toString();
  return s ? `?${s}` : "";
}

export type ComplianceCounts = Record<ComplianceStatus, number> & { required: number };

export function countStatuses(items: Pick<ComplianceItem, "status">[]): ComplianceCounts {
  const c: ComplianceCounts = { required: 0, missing: 0, expired: 0, expiring: 0, valid: 0 };
  for (const i of items) {
    c.required += 1;
    c[i.status] += 1;
  }
  return c;
}

/** Compliant = nothing required is missing or expired (expiring soon still counts as held). */
export function isCompliant(c: ComplianceCounts): boolean {
  return c.missing === 0 && c.expired === 0;
}

export type ComplianceRow = {
  person: CompliancePerson;
  /** Required qualification type id → item. Types not required for the person are absent. */
  cells: Map<string, ComplianceItem>;
  counts: ComplianceCounts;
};

export type ComplianceMatrix = {
  /** Required types that appear for at least one shown person, by name. */
  columns: { id: string; name: string }[];
  rows: ComplianceRow[];
  totals: ComplianceCounts & { people: number; compliantPeople: number };
};

/**
 * Arranges items into people × required qualifications after applying the filters.
 * People with no requirement are left out (nothing to show); people are sorted by name.
 */
export function buildComplianceMatrix(
  items: ComplianceItem[],
  people: CompliancePerson[],
  f: ComplianceFilter,
): ComplianceMatrix {
  const byPerson = new Map<string, ComplianceItem[]>();
  for (const i of items)
    byPerson.set(i.membership_id, [...(byPerson.get(i.membership_id) ?? []), i]);

  const rows: ComplianceRow[] = [];
  for (const person of people) {
    const mine = byPerson.get(person.membershipId);
    if (!mine?.length) continue;
    if (f.locationId && !person.locationIds.includes(f.locationId)) continue;
    if (f.departmentId && !person.departmentIds.includes(f.departmentId)) continue;
    if (f.roleId && person.roleId !== f.roleId) continue;
    const counts = countStatuses(mine);
    if (f.gapsOnly && isCompliant(counts)) continue;
    rows.push({
      person,
      cells: new Map(mine.map((i) => [i.qualification_type_id, i])),
      counts,
    });
  }
  rows.sort((a, b) => a.person.name.localeCompare(b.person.name, "en-GB"));

  const names = new Map<string, string>();
  for (const r of rows)
    for (const i of r.cells.values()) names.set(i.qualification_type_id, i.qualification_name);
  const columns = [...names]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));

  const totals = {
    ...countStatuses(rows.flatMap((r) => [...r.cells.values()])),
    people: rows.length,
    compliantPeople: rows.filter((r) => isCompliant(r.counts)).length,
  };
  return { columns, rows, totals };
}

/** One CSV line per person × required qualification (header excluded), in matrix order. */
export function complianceCsvRows(
  m: ComplianceMatrix,
  statusLabel: (s: ComplianceStatus) => string,
  formatDate: (d: string) => string,
): string[][] {
  const out: string[][] = [];
  for (const r of m.rows)
    for (const col of m.columns) {
      const i = r.cells.get(col.id);
      if (!i) continue;
      out.push([
        r.person.name,
        r.person.roleName,
        i.qualification_name,
        statusLabel(i.status),
        i.expires_on ? formatDate(i.expires_on) : "",
      ]);
    }
  return out;
}

/**
 * Departments whose requirements a manager without all-department access may set or remove.
 * Mirrors private.can_access_department (and the requirement RLS): their own department, any
 * department at a property where they are placed without a department, and business-wide
 * departments (no property) when they have any placement without a department.
 * RLS is the real control; this only decides which controls to show.
 */
export function manageableDepartmentIds(
  departments: { id: string; location_id: string | null }[],
  mine: { location_id: string; department_id: string | null }[],
): Set<string> {
  const ownDepts = new Set(mine.flatMap((a) => (a.department_id ? [a.department_id] : [])));
  const wholeSites = new Set(mine.filter((a) => !a.department_id).map((a) => a.location_id));
  return new Set(
    departments
      .filter(
        (d) =>
          ownDepts.has(d.id) ||
          (d.location_id ? wholeSites.has(d.location_id) : wholeSites.size > 0),
      )
      .map((d) => d.id),
  );
}
