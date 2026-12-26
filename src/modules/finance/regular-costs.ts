type Row = { id: string; from_month: string; to_month: string | null; replaced_by: string | null };

/** The amount can still be changed or ended: it is the newest one, and its last month is not over. */
export const isLive = (c: Row, now: string) =>
  !c.replaced_by && (!c.to_month || (c.to_month >= now && c.to_month >= c.from_month));

/**
 * The amount that a changed cost carries on in, through every later change. `ended`: it has ended or never counted.
 * `elsewhere`: it moved to a place this person cannot see. `all` must hold every cost they can see, also those that
 * never counted.
 */
export function newestOf<T extends Row>(
  all: T[],
  cost: T,
  now: string,
): { cost: T } | { gone: "ended" | "elsewhere" } {
  let newest = cost;
  // A row replaces rows made before it, so this ends; the limit is for data that says otherwise.
  for (let i = 0; newest.replaced_by && i <= all.length; i++) {
    const next = all.find((c) => c.id === newest.replaced_by);
    if (!next) return { gone: "elsewhere" };
    newest = next;
  }
  return isLive(newest, now) ? { cost: newest } : { gone: "ended" };
}
