/**
 * Pure shaping for the manager phone Today screen (board MP1, owner approved 18/12/2026).
 * No database: it orders what the Action Centre and today's checklists already loaded.
 */

/**
 * The few items "Needs you now" shows: most severe first (1 is critical), then overdue ones,
 * then the soonest due, with undated items last. Returns a new array of at most `max` items.
 */
export function topNeeds<T extends { severity: number; due_at: string | null }>(
  open: readonly T[],
  now: number,
  max: number,
): T[] {
  const overdue = (i: T) => (i.due_at !== null && Date.parse(i.due_at) < now ? 0 : 1);
  const due = (i: T) => (i.due_at === null ? Number.POSITIVE_INFINITY : Date.parse(i.due_at));
  return [...open]
    .sort((a, b) => a.severity - b.severity || overdue(a) - overdue(b) || due(a) - due(b))
    .slice(0, max);
}

/** Today's checklists done (completed runs) out of all due today. */
export function checksDone(rows: readonly { run_status: string | null }[]): {
  done: number;
  total: number;
} {
  return { done: rows.filter((r) => r.run_status === "completed").length, total: rows.length };
}
