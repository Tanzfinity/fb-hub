/**
 * Department allocation of department-scoped modules (Settings → Modules → Departments).
 * A department with no saved rows uses every switched-on module; the database treats an
 * empty list as "not restricted".
 */

/**
 * What to save for a department from the ticked boxes: an empty list when every offered
 * module is ticked (not restricted), the ticked modules otherwise, or null when nothing is
 * ticked (an empty list would mean "everything", so it is refused).
 */
export function departmentModulesToSave(
  ticked: readonly string[],
  offered: readonly string[],
): string[] | null {
  const chosen = [...new Set(ticked.filter((m) => offered.includes(m)))].sort();
  if (chosen.length === 0) return null;
  if (offered.every((m) => chosen.includes(m))) return [];
  return chosen;
}

/** The boxes to show ticked for a department, given its saved rows. */
export function ticksForDepartment(
  saved: readonly string[],
  offered: readonly string[],
): Set<string> {
  return new Set(saved.length === 0 ? offered : offered.filter((m) => saved.includes(m)));
}

/**
 * How a department's card reads. Any saved row restricts it (the database limits it to the
 * saved modules even when those are switched off), so `noneOn` flags a department whose
 * people currently see no department module at all.
 */
export function departmentRestriction(
  saved: readonly string[],
  offered: readonly string[],
): { restricted: boolean; ticks: Set<string>; noneOn: boolean } {
  const restricted = saved.length > 0;
  const ticks = ticksForDepartment(saved, offered);
  return { restricted, ticks, noneOn: restricted && ticks.size === 0 };
}
