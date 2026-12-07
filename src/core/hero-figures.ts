/**
 * Small sums behind the turquoise hero cards. Each one works on data its page already loads,
 * so a hero figure always equals what the page shows below it.
 */

/** Checklists not yet completed today (Today page). */
export function checksLeft(sum: { done: number; total: number; problem: number }): number {
  return Math.max(sum.total - sum.done, 0);
}

/** The kind with the most items waiting (first listed wins a tie), or null when none is. */
export function largestKind<K extends string>(
  counts: Record<K, number>,
): { kind: K; count: number } | null {
  let best: { kind: K; count: number } | null = null;
  for (const kind of Object.keys(counts) as K[]) {
    const count = counts[kind];
    if (count > 0 && (!best || count > best.count)) best = { kind, count };
  }
  return best;
}

/** Equipment with no reading today, and the first such item (for the hero's link). */
export function firstUnchecked(
  equipment: { id: string }[],
  checkedToday: Set<string>,
): { count: number; firstId: string | null } {
  const unchecked = equipment.filter((e) => !checkedToday.has(e.id));
  return { count: unchecked.length, firstId: unchecked[0]?.id ?? null };
}

/** Temperature readings outside their limits. */
export function outOfRange(logs: { in_range: boolean }[]): number {
  return logs.filter((l) => !l.in_range).length;
}
