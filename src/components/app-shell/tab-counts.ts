/**
 * Counts for the area tabs (owner, 12/12/2026): the person's open Action Centre items, each
 * given to the tab whose page it links to (the longest matching address). Snoozed items and
 * items outside the tabs are left out. Tabs with nothing are not in the result.
 */
export function tabCounts(
  rows: readonly { link: string; snoozed_until: string | null }[],
  hrefs: readonly string[],
  now: number,
): Record<string, number> {
  const byLength = [...hrefs].sort((a, b) => b.length - a.length);
  const out: Record<string, number> = {};
  for (const row of rows) {
    if (row.snoozed_until && Date.parse(row.snoozed_until) > now) continue;
    const path = row.link.split(/[?#]/)[0].replace(/\/+$/, "");
    const tab = byLength.find((h) => path === h || path.startsWith(`${h}/`));
    if (tab) out[tab] = (out[tab] ?? 0) + 1;
  }
  return out;
}
