import type { TabCountsResult } from "./tab-counts";

/** The header and menu counts that come with the tab counts (17/12/2026). */
export type ShellBadge = "approvals" | "regulatory" | "inbox";
export type ShellBadges = Partial<Record<ShellBadge, number | null>>;

/** The tab-counts answer: the area tabs' counts, plus the badges asked for with `b=`. */
export type ShellCountsAnswer = TabCountsResult & { badges?: ShellBadges };

/** Counts and badges are read at most once a minute, to spare the database. */
export const SHELL_COUNTS_FRESH_MS = 60_000;

/**
 * Keeps the area tab counts (per area) and the badges (per business) in the browser for a
 * minute, read from the tab-counts GET route. Before 17/12/2026 every page made its own
 * database calls for the approvals and Regulatory badges. The badges and the tabs are separate
 * requests, so a slow or failed Action Centre read (the tabs) never holds up or loses the
 * badges; two asks for the same thing at once share one request. A failed answer is kept for
 * nothing and gives null, so no badge or count shows a wrong 0.
 */
export function createShellCountsStore(get: typeof fetch = fetch, now: () => number = Date.now) {
  const tabCache = new Map<string, { at: number; value: TabCountsResult }>();
  const badgeCache = new Map<string, { at: number; value: number | null }>();
  const inFlight = new Map<string, Promise<ShellCountsAnswer | null>>();
  const fresh = (at: number | undefined) => at !== undefined && now() - at < SHELL_COUNTS_FRESH_MS;

  function read(url: string, q: URLSearchParams): Promise<ShellCountsAnswer | null> {
    const address = `${url}?${q.toString()}`;
    const pending = inFlight.get(address);
    if (pending) return pending;
    const answer = (async () => {
      try {
        const res = await get(address, { cache: "no-store" });
        if (!res.ok) return null;
        return (await res.json()) as ShellCountsAnswer | null;
      } catch {
        return null;
      } finally {
        inFlight.delete(address);
      }
    })();
    inFlight.set(address, answer);
    return answer;
  }

  return {
    /** One area's tab counts: kept for a minute per area; null when they cannot be read. */
    async tabs(url: string, hrefs: string[]): Promise<TabCountsResult | null> {
      if (!hrefs.length) return { counts: {}, late: [] };
      const key = `${url}|${hrefs.join("|")}`;
      const hit = tabCache.get(key);
      if (hit && fresh(hit.at)) return hit.value;
      const q = new URLSearchParams();
      for (const h of hrefs) q.append("h", h);
      const answer = await read(url, q);
      if (!answer) return null;
      const value = { counts: answer.counts, late: answer.late };
      tabCache.set(key, { at: now(), value });
      return value;
    },

    /** The badges asked for: kept for a minute per business, unless `fresh`; null on failure. */
    async badges(
      url: string,
      names: ShellBadge[],
      opts: { fresh?: boolean } = {},
    ): Promise<ShellBadges | null> {
      const out: ShellBadges = {};
      const missing = names.filter((b) => {
        const hit = badgeCache.get(`${url}|${b}`);
        if (!opts.fresh && hit && fresh(hit.at)) {
          out[b] = hit.value;
          return false;
        }
        return true;
      });
      if (!missing.length) return out;
      const q = new URLSearchParams();
      for (const b of missing) q.append("b", b);
      const answer = await read(url, q);
      if (!answer) return null;
      const at = now();
      for (const b of missing) {
        out[b] = answer.badges?.[b] ?? null;
        badgeCache.set(`${url}|${b}`, { at, value: out[b] ?? null });
      }
      return out;
    },
  };
}

export type ShellCountsStore = ReturnType<typeof createShellCountsStore>;

/** The browser's one store (module level, so it outlives page changes). */
export const shellCounts = createShellCountsStore((...a) => fetch(...a));

/**
 * Whether the badges are read afresh for this page: on the Approvals pages, and on the first
 * page after leaving them, so the approvals badge follows the person's own decisions.
 */
export function badgesFresh(
  previousPath: string | undefined,
  path: string,
  approvalsPath: string,
): boolean {
  const on = (p: string | undefined) =>
    p !== undefined && (p === approvalsPath || p.startsWith(`${approvalsPath}/`));
  return on(path) || on(previousPath);
}
