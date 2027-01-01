export type JumpItem = {
  label: string;
  href: string;
  group?: string;
  /** Other words people use for the page ("holiday" for Leave), the likeliest first, with commas. */
  words?: string;
};

const lower = (s: string) => s.toLocaleLowerCase("en-GB");
/** True when a word in `text` starts with `q`. */
const startsWord = (text: string, q: string) => ` ${text}`.includes(` ${q}`);

/**
 * Pages matching what someone typed in the jump box: label starts with it, then label contains
 * it, then one of the page's other words (its first one before the rest), then every word typed is found somewhere, then the
 * page's group contains it. Help articles come after every page. Case-insensitive; the menu
 * order is kept within each rank.
 */
export function filterPages(items: JumpItem[], query: string, limit = 8): JumpItem[] {
  const q = lower(query).trim().replace(/\s+/g, " ");
  if (!q) return [];
  const typed = q.split(" ");
  const rank = (item: JumpItem) => {
    const label = lower(item.label);
    const words = lower(item.words ?? "").replaceAll(",", "");
    const group = lower(item.group ?? "");
    if (label.startsWith(q)) return 0;
    if (label.includes(q)) return 1;
    // One letter would match nearly every page's other words.
    if (q.length > 1 && words.startsWith(q)) return 2;
    if (q.length > 1 && startsWord(words, q)) return 3;
    if (typed.length > 1 && typed.every((w) => startsWord(`${label} ${words} ${group}`, w)))
      return 4;
    if (group.includes(q)) return 5;
    return -1;
  };
  const help = (item: JumpItem) => (item.href.startsWith("/help/") ? 1 : 0);
  return items
    .map((item, index) => ({ item, index, rank: rank(item), help: help(item) }))
    .filter((r) => r.rank >= 0)
    .sort((x, y) => x.help - y.help || x.rank - y.rank || x.index - y.index)
    .slice(0, limit)
    .map((r) => r.item);
}

/** Gives pages their other words; `words` is keyed by the address inside the business ("/rota"). */
export function withWords(
  items: JumpItem[],
  base: string,
  words: Record<string, string>,
): JumpItem[] {
  return items.map((i) => {
    const own = i.href.startsWith(`${base}/`) ? words[i.href.slice(base.length)] : undefined;
    return own ? { ...i, words: own } : i;
  });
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

/**
 * The jump box's list (Phase A2): the menu's pages, then the settings pages the person can open
 * that the menu lacks, then the help guides. Later entries lose ties, so the menu comes first.
 */
export function withHelpAndSettings(
  pages: JumpItem[],
  settings: JumpItem[],
  guides: { slug: string; title: string }[],
  groups: { settings: string; help: string },
): JumpItem[] {
  const seen = new Set(pages.map((p) => p.href));
  const extra = settings
    .filter((s) => !seen.has(s.href))
    .map((s) => ({ label: s.label, href: s.href, group: groups.settings }));
  const help = guides.map((g) => ({ label: g.title, href: `/help/${g.slug}`, group: groups.help }));
  return [...pages, ...extra, ...help];
}
