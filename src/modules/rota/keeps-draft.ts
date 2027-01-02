/**
 * Whether an address of the rota keeps the unsaved changes: the same week and department filter, in the week's table. Another one
 * starts afresh (the key of `RotaBoard`).
 */
export function keepsDraft(to: URL, { week, dept }: { week: string; dept: string }) {
  const q = to.searchParams;
  return (
    q.get("week") === week &&
    (q.get("dept") ?? "all") === dept &&
    (q.get("view") ?? "week") === "week"
  );
}
