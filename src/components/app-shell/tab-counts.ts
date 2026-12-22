import { DEADLINE_KINDS } from "@/core/action-centre";

/** What the area tabs load: open items per tab address, and the tabs with something late. */
export type TabCountsResult = { counts: Record<string, number>; late: string[] };

/** One open Action Centre item, as far as the tab counts need it. */
export type TabItem = {
  link: string;
  snoozed_until: string | null;
  due_at: string | null;
  kind: string;
};

/**
 * What every area's tab counts are worked out from (22/12/2026): the person's open items, and
 * how many of their own requests are still open (null when that could not be read). Read once,
 * used for every area. `at` is the server's time when the read began, so an older list never
 * replaces a newer one.
 */
export type TabSource = { items: TabItem[]; own: number | null; at: number };

/** The counts for these tabs (`base` is `/app/<org>`); own requests go on the Requests tab. */
export function countsFrom(
  { items, own }: TabSource,
  hrefs: readonly string[],
  base: string,
  now: number,
): TabCountsResult {
  const counts = tabCounts(items, hrefs, now);
  const requests = `${base}/requests`;
  // Not known: no count at all, rather than one that is too low.
  if (own === null) delete counts[requests];
  else if (own && hrefs.includes(requests)) counts[requests] = (counts[requests] ?? 0) + own;
  return { counts, late: lateTabs(items, hrefs, now) };
}

/**
 * The tab-counts answer's HTTP status: 200 with counts, 400 for a bad request ("invalid"), 503 when
 * the counts could not be read (for example a database timeout), so the logs show the real cause.
 */
export function tabCountsStatus(result: TabCountsResult | "invalid" | null): number {
  if (result === "invalid") return 400;
  return result ? 200 : 503;
}

/**
 * Pages that read the Action Centre themselves (an area's dashboard, the Action Centre and the
 * SOP list): asking for tab counts there as well would run its heavy query twice for one page.
 * They hand their list to the tabs with `<TabCountsFromPage>` instead.
 */
export function pageReadsActionCentre(pathname: string): boolean {
  return /^\/app\/[^/]+\/(areas\/[^/]+|actions|sops)\/?$/.test(pathname);
}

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
  const out: Record<string, number> = {};
  for (const row of rows) {
    const tab = tabFor(row, hrefs, now);
    if (tab) out[tab] = (out[tab] ?? 0) + 1;
  }
  return out;
}

/**
 * The tabs holding at least one open item past its due time (Option A, owner 12/12/2026): their
 * count shows in soft red; the others are grey. Same matching and snooze rule as `tabCounts`.
 * Only kinds whose `due_at` is a real deadline count (`DEADLINE_KINDS`, as the Action Centre).
 */
export function lateTabs(
  rows: readonly {
    link: string;
    snoozed_until: string | null;
    due_at: string | null;
    kind: string;
  }[],
  hrefs: readonly string[],
  now: number,
): string[] {
  const out = new Set<string>();
  for (const row of rows) {
    if (!DEADLINE_KINDS.has(row.kind)) continue;
    const due = row.due_at ? Date.parse(row.due_at) : NaN;
    if (!(due < now)) continue;
    const tab = tabFor(row, hrefs, now);
    if (tab) out.add(tab);
  }
  return [...out];
}

/** The tab an open, unsnoozed item belongs to (the longest matching address), if any. */
function tabFor(
  row: { link: string; snoozed_until: string | null },
  hrefs: readonly string[],
  now: number,
): string | undefined {
  if (row.snoozed_until && Date.parse(row.snoozed_until) > now) return undefined;
  const path = row.link.split(/[?#]/)[0].replace(/\/+$/, "");
  return [...hrefs]
    .sort((a, b) => b.length - a.length)
    .find((h) => path === h || path.startsWith(`${h}/`));
}
