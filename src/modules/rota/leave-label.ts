/**
 * What a leave block on the rota says. Owner decision M5 (09/12/2026): every leave is shown to
 * the people who can see it as exactly what it is, its leave type's name (Holiday leave,
 * Statutory sick leave, Maternity leave, …), on the grid, the day and range views, the print
 * view and the leave window. Who can see a leave row is unchanged: RLS decides
 * (leave_requests: the person, and rota managers who can manage them).
 *
 * `fallback` is only for a row whose type cannot be read (an older row with no type): the
 * translated kind, or "Leave".
 */
export function leaveLabel(
  leave: { leave_type_id?: string | null },
  typeNames: ReadonlyMap<string, string>,
  fallback: string,
): string {
  const name = leave.leave_type_id ? typeNames.get(leave.leave_type_id) : undefined;
  return name?.trim() ? name : fallback;
}

/** id → name, from the business's leave types (archived types keep their name). */
export function leaveTypeNames(
  types: readonly { id: string; name: string }[] | null | undefined,
): Map<string, string> {
  return new Map((types ?? []).map((t) => [t.id, t.name]));
}
