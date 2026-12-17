export type JumpItem = { label: string; href: string; group?: string };

/**
 * Pages matching what someone typed in the jump box: label starts with it,
 * then label contains it, then the page's group contains it. Case-insensitive;
 * the menu order is kept within each rank.
 */
export function filterPages(items: JumpItem[], query: string, limit = 8): JumpItem[] {
  const q = query.trim().toLocaleLowerCase("en-GB");
  if (!q) return [];
  const rank = (item: JumpItem) => {
    const label = item.label.toLocaleLowerCase("en-GB");
    if (label.startsWith(q)) return 0;
    if (label.includes(q)) return 1;
    if (item.group?.toLocaleLowerCase("en-GB").includes(q)) return 2;
    return -1;
  };
  return items
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .filter((r) => r.rank >= 0)
    .sort((x, y) => x.rank - y.rank || x.index - y.index)
    .slice(0, limit)
    .map((r) => r.item);
}

/**
 * Whether the jump box's popup shows, and whether its list is expanded. One character
 * opens it only when a page matches; from two characters it always opens, with the
 * "search everything" option or the no-pages hint. Empty, it opens only for recent pages.
 */
export function jumpPopup(
  open: boolean,
  query: string,
  optionCount: number,
): { showPopup: boolean; expanded: boolean } {
  // An empty field opens only with recent pages to offer (17/12/2026).
  const showPopup =
    open && (query.length === 0 ? optionCount > 0 : optionCount > 0 || query.length >= 2);
  return { showPopup, expanded: showPopup && optionCount > 0 };
}
