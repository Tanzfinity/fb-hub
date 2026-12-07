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

/**
 * Rows past their due date (before today, London dates) that are still active: the rule the
 * Maintenance and Audits row badges use. Order is kept, so the first is the first on the page.
 */
export function overdue<T>(
  rows: T[],
  today: string,
  pick: (row: T) => { due: string | null; active: boolean },
): T[] {
  return rows.filter((r) => {
    const { due, active } = pick(r);
    return active && due !== null && due < today;
  });
}

/** What the rota hero says: changes waiting to be published, a published week, or no shifts. */
export function publishState(p: {
  drafts: number;
  changed: number;
  removed: number;
  published: number;
}): { state: "changes" | "published" | "empty"; count: number } {
  const count = p.drafts + p.changed + p.removed;
  if (count > 0) return { state: "changes", count };
  return { state: p.published > 0 ? "published" : "empty", count: 0 };
}

/** Stock: the low-stock hero describes live items, so it is hidden for archived items and when the list failed to load. */
export function stockHeroShown(s: { archived: boolean; failed: boolean }): boolean {
  return !s.archived && !s.failed;
}

/** Approvals: the lists stop at a limit per kind, so a kind at its limit may have more; the total then reads "N+". */
export function cappedTotal<K extends string>(
  counts: Record<K, number>,
  limits: Record<K, number>,
): number | string {
  const keys = Object.keys(counts) as K[];
  const total = keys.reduce((n, k) => n + counts[k], 0);
  return keys.some((k) => counts[k] > 0 && counts[k] >= limits[k]) ? `${total}+` : total;
}

/**
 * Briefings: the ones that need confirming and that the person has not read, in page order (the
 * first is the hero's link). Their own briefings are left out: authors cannot confirm them, and
 * the Action Centre leaves them out too.
 */
export function unreadBriefings<
  T extends { id: string; requires_ack: boolean; published_by?: string | null },
>(list: T[], read: Set<string>, userId?: string): T[] {
  return list.filter(
    (b) => b.requires_ack && !read.has(b.id) && (userId === undefined || b.published_by !== userId),
  );
}

/** Handovers: open issues marked urgent, for the hero's red pill. */
export function urgentCount(items: { severity: string }[]): number {
  return items.filter((i) => i.severity === "urgent").length;
}

/** A hero describes the data under it, so it is hidden when any read it depends on failed. */
export function allLoaded(results: { error: unknown }[]): boolean {
  return results.every((r) => !r.error);
}

/**
 * Briefings: where the hero's arrow goes. Today's first, then the most recent earlier one (a
 * missed briefing), then the soonest upcoming one. Dates are London `YYYY-MM-DD` strings.
 */
export function firstToRead<T extends { briefing_date: string }>(
  list: T[],
  today: string,
): T | null {
  const by = (a: T, b: T) => a.briefing_date.localeCompare(b.briefing_date);
  const todays = list.filter((b) => b.briefing_date === today);
  const earlier = list.filter((b) => b.briefing_date < today).sort((a, b) => by(b, a));
  const upcoming = list.filter((b) => b.briefing_date > today).sort(by);
  return todays[0] ?? earlier[0] ?? upcoming[0] ?? null;
}

/** Handovers: the urgent count for the hero's pill; at the list's limit more may be urgent, so "N+". */
export function urgentFigure(items: { severity: string }[], limit: number): number | string {
  const n = urgentCount(items);
  return items.length >= limit && n > 0 ? `${n}+` : n;
}

/**
 * A work queue's hero (Action Centre, tasks, issues): how many items, how many are urgent by
 * the page's rule, and the first item and first urgent item in list order (for the arrow).
 */
export function queueFigures<T>(
  items: T[],
  isUrgent: (item: T) => boolean,
): { count: number; urgent: number; first: T | null; firstUrgent: T | null } {
  const urgentItems = items.filter(isUrgent);
  return {
    count: items.length,
    urgent: urgentItems.length,
    first: items[0] ?? null,
    firstUrgent: urgentItems[0] ?? null,
  };
}
