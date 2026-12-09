/**
 * The person's own record on the Me page, assembled from rows they can already read about
 * themselves (pure; tested without a database). No HR or pay data: that stays on the existing
 * staff record page behind hr_* functions and a two-step sign-in.
 */

export type AssignmentRow = {
  id: string;
  location_id: string;
  department_id: string | null;
  job_title: string | null;
  job_position_id: string | null;
  is_primary: boolean | null;
};

export type AssignmentLine = {
  id: string;
  place: string;
  /** null: works across the whole property. */
  department: string | null;
  position: string | null;
  primary: boolean;
};

/**
 * One line per assignment: property, department (or the whole property), and the job position
 * (the business's list) or, failing that, the free-text job title. Primary first, then by
 * property and department name. Names the person cannot read come back as "".
 */
export function assignmentLines(
  rows: AssignmentRow[],
  names: {
    places: ReadonlyMap<string, string>;
    departments: ReadonlyMap<string, string>;
    positions: ReadonlyMap<string, string>;
  },
): AssignmentLine[] {
  return rows
    .map((r) => ({
      id: r.id,
      place: names.places.get(r.location_id) ?? "",
      department: r.department_id ? (names.departments.get(r.department_id) ?? "") : null,
      position:
        (r.job_position_id ? names.positions.get(r.job_position_id) : undefined) ??
        (r.job_title?.trim() || null),
      primary: Boolean(r.is_primary),
    }))
    .sort(
      (a, b) =>
        Number(b.primary) - Number(a.primary) ||
        a.place.localeCompare(b.place) ||
        (a.department ?? "").localeCompare(b.department ?? "") ||
        a.id.localeCompare(b.id),
    );
}

export type QualificationRow = {
  qualification_name: string;
  status: string;
  expires_on: string | null;
};

const STATUS_RANK: Record<string, number> = { expired: 0, missing: 1, expiring: 2, valid: 3 };

/** Required qualifications, the ones needing action first. */
export function sortQualifications<T extends QualificationRow>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9) ||
      a.qualification_name.localeCompare(b.qualification_name),
  );
}
