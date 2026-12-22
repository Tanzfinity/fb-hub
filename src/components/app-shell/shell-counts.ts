import { countsFrom, type TabCountsResult, type TabSource } from "./tab-counts";

/** The header and menu counts that come with the tab counts (17/12/2026). */
export type ShellBadge = "approvals" | "regulatory" | "inbox";
export type ShellBadges = Partial<Record<ShellBadge, number | null>>;

/**
 * The tab-counts answer: the open items every area's tabs are counted from (`i=1`) and the badges
 * asked for with `b=`. `counts` and `late` answer the older `h=` form, still sent by pages opened
 * before 22/12/2026.
 */
export type ShellCountsAnswer = TabCountsResult & { source?: TabSource; badges?: ShellBadges };

/** Counts and badges are read at most once a minute, to spare the database. */
export const SHELL_COUNTS_FRESH_MS = 60_000;

/**
 * Keeps the open items the area tabs are counted from and the badges (both per business) in the
 * browser for a minute, read from the tab-counts GET route. Every area is counted from the one
 * list, so moving between areas does not run the Action Centre's heavy query again (22/12/2026).
 * Before 17/12/2026 every page made its own database calls for the approvals and Regulatory badges.
 * The badges and the tabs are separate
 * requests, so a slow or failed Action Centre read (the tabs) never holds up or loses the
 * badges; two asks for the same thing at once share one request. A failed answer is kept for
 * nothing and gives null, so no badge or count shows a wrong 0.
 */
export function createShellCountsStore(get: typeof fetch = fetch, now: () => number = Date.now) {
  const sources = new Map<string, { at: number; value: TabSource }>();
  // Raised by clear(): an answer still on its way for the last person is then dropped.
  let round = 0;
  const listeners = new Set<() => void>();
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
      }
    })();
    inFlight.set(address, answer);
    void answer.then(() => {
      if (inFlight.get(address) === answer) inFlight.delete(address);
    });
    return answer;
  }

  /** Keeps a list unless one read later (or the same one) is already here: true when kept. */
  function keep(url: string, value: TabSource): boolean {
    const held = sources.get(url);
    if (held && held.value.at >= value.at) return false;
    sources.set(url, { at: now(), value });
    return true;
  }

  return {
    /** One area's tab counts, from the business's one list; null when it cannot be read. */
    async tabs(url: string, hrefs: string[]): Promise<TabCountsResult | null> {
      if (!hrefs.length) return { counts: {}, late: [] };
      const hit = this.known(url, hrefs);
      if (hit) return hit;
      const asked = round;
      const answer = await read(url, new URLSearchParams({ i: "1" }));
      if (!answer?.source || asked !== round) return null;
      keep(url, answer.source);
      return this.known(url, hrefs);
    },

    /** The same counts when the list is already here and less than a minute old; else null. */
    known(url: string, hrefs: string[]): TabCountsResult | null {
      const hit = sources.get(url);
      if (!hit || !fresh(hit.at)) return null;
      return countsFrom(hit.value, hrefs, url.replace(/\/tab-counts$/, ""), now());
    },

    /**
     * The list a page has read for itself, so the tabs need no read of their own. Browser Back
     * shows a page with its old list again: that one is ignored.
     */
    give(url: string, value: TabSource) {
      if (!keep(url, value)) return;
      for (const listener of listeners) listener();
    },

    /** Calls `listener` whenever a page gives its list; returns how to stop. */
    onGiven(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Forgets everything: one person's counts are never left for the next to sign in. */
    clear() {
      round++;
      sources.clear();
      badgeCache.clear();
      inFlight.clear();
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
      const asked = round;
      const answer = await read(url, q);
      if (!answer || asked !== round) return null;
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
