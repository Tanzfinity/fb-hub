import type { TabCountsResult } from "./tab-counts";

/** The header and menu counts that come with the tab counts (17/12/2026). */
export type ShellBadge = "approvals" | "regulatory";
export type ShellBadges = Partial<Record<ShellBadge, number | null>>;

/** The tab-counts answer: the area tabs' counts, plus the badges asked for with `b=`. */
export type ShellCountsAnswer = TabCountsResult & { badges?: ShellBadges };

/** Counts and badges are read at most once a minute, to spare the database. */
export const SHELL_COUNTS_FRESH_MS = 60_000;

type Batch = {
  hrefs: string[];
  badges: Set<ShellBadge>;
  answer: Promise<ShellCountsAnswer | null>;
};

/**
 * Keeps the area tab counts (per area) and the badges (per business) in the browser for a
 * minute, and asks for whatever is missing in ONE request to the tab-counts GET route: asks
 * made in the same moment (the tabs and the badges, as the page shows) share it. Before
 * 17/12/2026 every page made its own database calls for the approvals and Regulatory badges.
 * A failed answer is kept for nothing and gives null, so no badge or count shows a wrong 0.
 */
export function createShellCountsStore(get: typeof fetch = fetch, now: () => number = Date.now) {
  const tabCache = new Map<string, { at: number; value: TabCountsResult }>();
  const badgeCache = new Map<string, { at: number; value: number | null }>();
  const pending = new Map<string, Batch>();
  const fresh = (at: number | undefined) => at !== undefined && now() - at < SHELL_COUNTS_FRESH_MS;

  function ask(url: string, hrefs: string[], badges: ShellBadge[]): Batch {
    let batch = pending.get(url);
    if (!batch) {
      const b: Batch = { hrefs: [], badges: new Set(), answer: Promise.resolve(null) };
      b.answer = new Promise<void>((r) => setTimeout(r, 0)).then(() => {
        pending.delete(url);
        return send(url, b);
      });
      pending.set(url, b);
      batch = b;
    }
    for (const h of hrefs) if (!batch.hrefs.includes(h)) batch.hrefs.push(h);
    for (const b of badges) batch.badges.add(b);
    return batch;
  }

  async function send(url: string, batch: Batch): Promise<ShellCountsAnswer | null> {
    const q = new URLSearchParams();
    for (const h of batch.hrefs) q.append("h", h);
    for (const b of batch.badges) q.append("b", b);
    try {
      const res = await get(`${url}?${q.toString()}`, { cache: "no-store" });
      if (!res.ok) return null;
      const answer = (await res.json()) as ShellCountsAnswer | null;
      if (!answer) return null;
      const at = now();
      if (batch.hrefs.length)
        tabCache.set(`${url}|${batch.hrefs.join("|")}`, {
          at,
          value: { counts: answer.counts, late: answer.late },
        });
      for (const b of batch.badges)
        badgeCache.set(`${url}|${b}`, { at, value: answer.badges?.[b] ?? null });
      return answer;
    } catch {
      return null;
    }
  }

  return {
    /** One area's tab counts: kept for a minute per area; null when they cannot be read. */
    async tabs(url: string, hrefs: string[]): Promise<TabCountsResult | null> {
      if (!hrefs.length) return { counts: {}, late: [] };
      const hit = tabCache.get(`${url}|${hrefs.join("|")}`);
      if (hit && fresh(hit.at)) return hit.value;
      const answer = await ask(url, hrefs, []).answer;
      return answer ? { counts: answer.counts, late: answer.late } : null;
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
      const answer = await ask(url, [], missing).answer;
      if (!answer) return null;
      for (const b of missing) out[b] = answer.badges?.[b] ?? null;
      return out;
    },
  };
}

export type ShellCountsStore = ReturnType<typeof createShellCountsStore>;

/** The browser's one store (module level, so it outlives page changes). */
export const shellCounts = createShellCountsStore((...a) => fetch(...a));
