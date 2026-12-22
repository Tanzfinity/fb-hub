import { DEADLINE_KINDS } from "@/core/action-centre";

/** What the area tabs load: open items per tab address, and the tabs with something late. */
export type TabCountsResult = { counts: Record<string, number>; late: string[] };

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
