/**
 * "Next up" lists for the clear-glass header panels (plan 2026-12-13, stage L5). They only
 * reorder rows the page has already loaded; the full lists below the header stay as they are.
 */

type ChecklistRow = {
  template_name: string;
  due_time: string | null;
  run_status: string | null;
  is_overdue: boolean;
};

/** Today's checklists still to finish: overdue first, then by due time (none last), then name. */
export function dueNext<T extends ChecklistRow>(rows: readonly T[]): T[] {
  return rows
    .filter((r) => r.run_status !== "completed")
    .sort(
      (a, b) =>
        Number(b.is_overdue) - Number(a.is_overdue) ||
        (a.due_time ?? "99").localeCompare(b.due_time ?? "99") ||
        a.template_name.localeCompare(b.template_name),
    );
}

/** The Checklists tab's order: still to do (as dueNext), then the finished ones by name. */
export function todayOrder<T extends ChecklistRow>(rows: readonly T[]): T[] {
  return [
    ...dueNext(rows),
    ...rows
      .filter((r) => r.run_status === "completed")
      .sort((a, b) => a.template_name.localeCompare(b.template_name)),
  ];
}

/** Unresolved issues, newest report first. */
export function newestOpen<T extends { status: string; reported_at: string }>(
  issues: readonly T[],
): T[] {
  return issues
    .filter((i) => i.status !== "resolved")
    .sort((a, b) => b.reported_at.localeCompare(a.reported_at));
}
