/** Shared logic for "approve selected"-style actions: one database call per item, in turn. */

/** Most items one click may decide. */
export const BULK_MAX = 100;

export type BulkFailure = { id: string; reason: string };
export type BulkOutcome = { done: number; failed: BulkFailure[] };

/**
 * Runs `fn` once for each distinct id, one after another (gentle on the database), and
 * carries on after a failure, recording the reason from `reasonOf`.
 */
export async function runEach(
  ids: string[],
  fn: (id: string) => Promise<void>,
  reasonOf: (error: unknown) => string,
): Promise<BulkOutcome> {
  const unique = [...new Set(ids)];
  if (unique.length > BULK_MAX) throw new Error(`At most ${BULK_MAX} items at a time`);
  const out: BulkOutcome = { done: 0, failed: [] };
  for (const id of unique) {
    try {
      await fn(id);
      out.done += 1;
    } catch (error) {
      out.failed.push({ id, reason: reasonOf(error) });
    }
  }
  return out;
}

/** Each distinct reason with how many items it stopped, most common first. */
export function groupReasons(failed: BulkFailure[]): { reason: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const f of failed) counts.set(f.reason, (counts.get(f.reason) ?? 0) + 1);
  return [...counts]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}
