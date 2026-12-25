import { uuidSchema } from "@/core/schemas";

type Assignment = {
  location_id: string;
  department_id: string | null;
  is_main_department: boolean;
};

/**
 * What to save for one property: `departments` null = not working there, [] = the whole
 * property, otherwise exactly these departments. `primary` is the main department (or null
 * to leave it to the database: kept, or moved to the first one when it was taken away).
 */
export type WorkplaceChange = {
  locationId: string;
  departments: string[] | null;
  primary: string | null;
};

/**
 * Reads the "Where they work" form against what the person has now. Per property:
 * `assign_<locationId>` (always sent: marks the property as on the form),
 * `whole_<locationId>` = "1" (the whole property; wins over departments),
 * `dept_<locationId>` = <departmentId>, repeated for each department ticked,
 * `primary_<locationId>` = "" | <departmentId>.
 * `departmentLocation` maps each department that may be chosen (current ones, plus an
 * archived one the person is still in) to its property. Returns only the properties that
 * change, or null when the form names something it should not. The database checks again.
 */
export function workplaceChanges(
  entries: Iterable<[string, FormDataEntryValue]>,
  visibleLocations: ReadonlySet<string>,
  departmentLocation: ReadonlyMap<string, string | null>,
  current: readonly Assignment[],
): WorkplaceChange[] | null {
  const submitted: string[] = [];
  const whole = new Set<string>();
  const depts = new Map<string, string[]>();
  const primary = new Map<string, string>();
  for (const [key, raw] of entries) {
    const value = String(raw);
    const at = key.indexOf("_");
    if (at < 0) continue;
    const field = key.slice(0, at);
    const locationId = key.slice(at + 1);
    if (!["assign", "whole", "dept", "primary"].includes(field)) continue;
    if (!visibleLocations.has(locationId)) return null;
    if (field === "assign") submitted.push(locationId);
    else if (field === "whole") {
      if (value !== "1") return null;
      whole.add(locationId);
    } else if (field === "dept") {
      if (!uuidSchema.safeParse(value).success) return null;
      if (departmentLocation.get(value) !== locationId) return null;
      const list = depts.get(locationId) ?? [];
      if (!list.includes(value)) list.push(value);
      depts.set(locationId, list);
    } else if (value !== "") {
      if (!uuidSchema.safeParse(value).success) return null;
      primary.set(locationId, value);
    }
  }

  const changes: WorkplaceChange[] = [];
  for (const locationId of new Set(submitted)) {
    const chosen = depts.get(locationId) ?? [];
    const departments: string[] | null = whole.has(locationId)
      ? []
      : chosen.length > 0
        ? chosen
        : null;
    let main = departments && departments.length > 0 ? (primary.get(locationId) ?? null) : null;
    if (main !== null && !departments!.includes(main)) return null;

    const here = current.filter((a) => a.location_id === locationId);
    const now = new Set(here.map((a) => a.department_id ?? ""));
    const wanted = new Set(
      departments === null ? [] : departments.length === 0 ? [""] : departments,
    );
    const same =
      departments === null
        ? here.length === 0
        : now.size === wanted.size && [...wanted].every((d) => now.has(d));
    // Asking for the main department it already is changes nothing.
    if (main !== null && here.some((a) => a.department_id === main && a.is_main_department))
      main = null;
    if (same && main === null) continue;
    changes.push({ locationId, departments, primary: main });
  }
  // Added places first: a manager who moves somebody between two properties must still share
  // one with them when the new place is saved.
  return changes.sort((a, b) => Number(a.departments === null) - Number(b.departments === null));
}
