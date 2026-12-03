/**
 * The rota's department filter: "all", or one or more departments (and/or
 * "none" for shifts without a department). In the URL it is a comma list
 * (`dept=a,b`); a form with several ticked boxes sends `dept=a&dept=b`, and
 * both are accepted. Unknown ids are dropped.
 */
export type DeptFilter = {
  /** Every department is shown. */
  all: boolean;
  /** Selected department ids. */
  ids: string[];
  /** Shifts without a department are shown. */
  none: boolean;
  /** The value to put back in the URL ("all" or a comma list). */
  param: string;
};

export function parseDeptFilter(
  raw: string | string[] | undefined,
  departments: readonly { id: string }[],
): DeptFilter {
  const valid = new Set(departments.map((d) => d.id));
  const parts = (Array.isArray(raw) ? raw : raw ? [raw] : [])
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean);
  if (parts.includes("all")) return { all: true, ids: [], none: false, param: "all" };
  const ids = [...new Set(parts.filter((p) => valid.has(p)))];
  const none = parts.includes("none");
  if (!ids.length && !none) return { all: true, ids: [], none: false, param: "all" };
  return { all: false, ids, none, param: [...ids, ...(none ? ["none"] : [])].join(",") };
}

/** Whether a shift (or requirement) in this department is shown. */
export function matchesDept(f: DeptFilter, departmentId: string | null): boolean {
  if (f.all) return true;
  return departmentId ? f.ids.includes(departmentId) : f.none;
}

/** Whether a person assigned to these departments belongs in the filtered view. */
export function memberInDept(f: DeptFilter, departmentIds: readonly string[] | undefined) {
  if (f.all) return true;
  return (departmentIds ?? []).some((d) => f.ids.includes(d));
}
