/** Whether a property's spa is linked to a department that can still be chosen. */
export type DepartmentLinkState = "linked" | "unset" | "archived";

/** `choices` are the property's departments in use: a linked one that is not among them was archived. */
export function departmentLinkState(
  departmentId: string | null | undefined,
  choices: string[],
): DepartmentLinkState {
  if (!departmentId) return "unset";
  return choices.includes(departmentId) ? "linked" : "archived";
}

/**
 * What the spa pages say about access. Row-level security decides what is read; this stops a closed
 * spa looking like an empty one. `locationIds` is null when the check itself failed.
 */
export type SpaAccess = "open" | "closed" | "closed_here" | "unknown";

export function spaAccess(
  locationIds: string[] | null,
  currentLocationId: string | null,
): SpaAccess {
  if (!locationIds) return "unknown";
  if (!locationIds.length) return "closed";
  if (currentLocationId && !locationIds.includes(currentLocationId)) return "closed_here";
  return "open";
}
